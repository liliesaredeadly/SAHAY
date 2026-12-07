import { Queue, Worker } from 'bullmq';
import { join } from 'node:path';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { findDuplicateCandidates, runPipeline } from '../../../packages/core/src/pipeline';
import type { Store, Job } from '../../api/src/store';
import type { Storage } from '../../api/src/storage';
import { normalizeVideo, MAX_VIDEO_BYTES } from '../../api/src/media';
import type { Config } from '../../api/src/config';

export async function startWorker({store,storage,config}:{store:Store;storage:Storage;config:Config}){
  let closing=false,active=0,loopBusy=false,failures=0,circuitUntil=0;
  let queue:Queue|undefined,redisWorker:Worker|undefined;
  const running=new Set<Promise<void>>();
  const localStarts:number[]=[];
  const requestsPerMinute=Math.max(1,Number(process.env.AI_RPM||12));
  async function processJob(job:Job){
    const heartbeat=setInterval(()=>store.heartbeatJob(job.id,job.attempts).catch(()=>{}),30000);heartbeat.unref();
    try{
      let report=await store.getReport(job.sessionId,job.reportId);
      if(!report||report.verificationStatus==='rejected'){await store.completeJob(job.id,job.attempts);return;}
      if(!await store.markProcessing(job.sessionId,job.reportId,job))return;
      let keys=await store.rawMedia(job.sessionId,job.reportId);
      if(report.media&&report.media.status!=='ready'){
        if(!keys?.rawKey)throw Error('Video source is not available.');
        if(!await store.updateMedia(job.sessionId,job.reportId,{...report.media,status:'processing',error:null},undefined,job))return;
        const input=await storage.materialize(keys.rawKey),directory=join(config.dataDir,'tmp');await mkdir(directory,{recursive:true});
        const output=join(directory,randomUUID()+'.mp4');
        let readyKey:string|undefined,adopted=false;
        try{
          const result=await normalizeVideo(input.path,output);readyKey='ready/'+randomUUID()+'.mp4';
          await storage.putFile(readyKey,output,'video/mp4');
          adopted=await store.updateMedia(job.sessionId,job.reportId,{...report.media,status:'ready',mime:'video/mp4',bytes:result.bytes,durationSeconds:result.durationSeconds,url:'/api/reports/'+job.reportId+'/media',error:null},readyKey,job);
          if(!adopted){await storage.delete(readyKey).catch(()=>{});return;}
          await storage.delete(keys.rawKey).catch(()=>{});
        }catch(error){
          if(readyKey&&!adopted)await storage.delete(readyKey).catch(()=>{});
          const message=error instanceof Error?error.message:'The video could not be validated.';
          await store.updateMedia(job.sessionId,job.reportId,{...report.media,status:'rejected',url:null,error:message},undefined,job);
          throw error;
        }finally{await input.cleanup();await rm(output,{force:true}).catch(()=>{});}
        report=(await store.getReport(job.sessionId,job.reportId))!;keys=await store.rawMedia(job.sessionId,job.reportId);
      }
      if(!config.provider.configured){await store.failReport(job.sessionId,job.reportId,'Meta AI is not configured. Manual review remains available.',job);await store.deadJob(job.id,'not_configured',job.attempts);return;}
      if(report.media?.status==='rejected')throw Error('This video was rejected by validation. Submit a valid clip.');
      let video:{dataUrl:string;durationSeconds:number}|undefined;
      let materialized:{path:string;cleanup:()=>Promise<void>}|undefined;
      try{
        if(report.media&&keys?.readyKey){
          const materializedClip=await storage.materialize(keys.readyKey);materialized=materializedClip;
          const bytes=await readFile(materializedClip.path);if(bytes.length>MAX_VIDEO_BYTES)throw Error('Video exceeds the analysis limit.');
          video={dataUrl:'data:video/mp4;base64,'+bytes.toString('base64'),durationSeconds:report.media.durationSeconds!};
        }
        if(!await store.isJobCurrent(job))return;
        await store.reserveAiCall(config.maxAiCalls);
        if(!await store.isJobCurrent(job))return;
        const source=report.message+(report.reportedLocation?'\nReported location: '+report.reportedLocation:'');
        const result=await runPipeline({message:source,video},config.provider);
        if(!await store.applyPipeline(job.sessionId,job.reportId,result,job))return;
        const latest=(await store.getReport(job.sessionId,job.reportId))!;
        const reports=(await store.listReports(job.sessionId,{limit:100})).reports;
        if(!await store.setDuplicateCandidates(job.sessionId,job.reportId,findDuplicateCandidates(latest,reports.filter(item=>item.id!==job.reportId)),job))return;
        await store.completeJob(job.id,job.attempts);failures=0;
      }finally{await materialized?.cleanup();}
    }catch(error){
      const typed=error as {code?:string;retryable?:boolean;status?:number;message?:string};
      const transient=typed.retryable===true;
      // Only application/provider errors carry approved safe text.
      const safe=typed.code&&typeof typed.message==='string'?typed.message:'Analysis could not complete. Manual review remains available.';
      if(transient&&job.retryCount<3&&!closing){failures++;if(failures>=3)circuitUntil=Date.now()+30000;await store.retryJob(job.id,Math.min(60000,2000*2**job.retryCount),safe,job.attempts);}
      else{await store.failReport(job.sessionId,job.reportId,safe,job).catch(()=>{});await store.deadJob(job.id,safe,job.attempts);}
    }finally{clearInterval(heartbeat);}
  }
  function launch(job:Job){active++;const promise=processJob(job).finally(()=>{active--;running.delete(promise);});running.add(promise);}
  const connection=config.redisUrl?(()=>{const url=new URL(config.redisUrl!);return {host:url.hostname,port:Number(url.port)||6379,password:url.password?decodeURIComponent(url.password):undefined,username:url.username?decodeURIComponent(url.username):undefined,db:Number(url.pathname.slice(1))||0,...(url.protocol==='rediss:'?{tls:{}}:{}),maxRetriesPerRequest:null};})():undefined;
  if(connection){
    queue=new Queue('sahay-analysis',{connection});
    queue.setGlobalConcurrency(config.workerConcurrency).catch(()=>{});
    redisWorker=new Worker('sahay-analysis',async item=>{if(closing||Date.now()<circuitUntil)return;const job=await store.claimJob(Date.now(),120000,String(item.data.id));if(job)await processJob(job);},{connection,concurrency:config.workerConcurrency,limiter:{max:requestsPerMinute,duration:60000}});
    redisWorker.on('error',()=>{/* DB outbox remains recoverable; Redis retries its connection. */});
  }
  async function tick(){
    if(closing||loopBusy||Date.now()<circuitUntil)return;loopBusy=true;
    try{
      if(queue){for(const job of await store.pendingJobs(30))await queue.add('analyze',{id:job.id},{jobId:String(job.id)+'_'+String(job.attempts),attempts:1,removeOnComplete:true,removeOnFail:true});}
      else{
        while(localStarts.length&&localStarts[0]<Date.now()-60000)localStarts.shift();
        while(active<config.workerConcurrency&&localStarts.length<requestsPerMinute){
          const job=await store.claimJob();if(!job)break;localStarts.push(Date.now());launch(job);
        }
      }
    }catch{/* Intake and operator review remain available; retry polling next tick. */}
    finally{loopBusy=false;}
  }
  const interval=setInterval(tick,500);interval.unref();await tick();
  return {async close(){closing=true;clearInterval(interval);await redisWorker?.close();await Promise.allSettled([...running]);await queue?.close();}};
}
