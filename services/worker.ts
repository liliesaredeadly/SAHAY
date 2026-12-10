import dotenv from 'dotenv';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {configuredProvider} from '../domains/intelligence/provider';
import {processJob,type ClaimedJob} from './process-job';
import {logEvent} from '../lib/operations/log';

function limit(value:string|undefined,fallback:number,max:number){if(!value?.trim())return fallback;const parsed=Number(value);return Number.isFinite(parsed)?Math.max(1,Math.min(max,Math.trunc(parsed))):fallback;}
export function workerSettings(env:Record<string,string|undefined>=process.env){return {concurrency:limit(env.WORKER_CONCURRENCY,2,4),rpm:limit(env.AI_RPM,12,60)};}
function wait(ms:number,signal?:AbortSignal):Promise<void>{
 return new Promise((done,reject)=>{
  if(signal?.aborted){reject(Error('Worker request cancelled.'));return;}
  const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
  const abort=()=>{cleanup();reject(Error('Worker request cancelled.'));};
  const timer=setTimeout(()=>{cleanup();done();},ms);
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
 });
}
/** Limits actual ASR/model requests across all jobs in this worker process. */
export function createAiCallGate(requestsPerMinute:number){
 const rpm=limit(String(requestsPerMinute),12,60),starts:number[]=[];
 let tail=Promise.resolve();
 return (signal:AbortSignal):Promise<void>=>{
  const scheduled=tail.then(async()=>{
   for(;;){
    if(signal.aborted)throw Error('Worker request cancelled.');
    const now=Date.now();while(starts.length&&starts[0]<=now-60_000)starts.shift();
    if(starts.length<rpm){starts.push(now);return;}
    await wait(Math.max(1,starts[0]+60_000-now),signal);
   }
  });
  tail=scheduled.catch(()=>{});return scheduled;
 };
}

export async function runWorker(){
 dotenv.config({path:['.env.local','.env'],quiet:true});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key){console.error('Configure NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before starting the worker. See README.md.');process.exitCode=1;return;}
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(input,init)=>{
  const deadline=AbortSignal.timeout(60_000);
  return await fetch(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,deadline]):deadline});
 }}});
 const workerId=randomUUID(),shutdown=new AbortController();
 const provider=configuredProvider();
 const settings=workerSettings(),beforeAiCall=createAiCallGate(settings.rpm);
 const active=new Set<Promise<void>>();
 const stop=()=>shutdown.abort();process.once('SIGINT',stop);process.once('SIGTERM',stop);
 let nextPulse=0,queueFailures=0,pulseFailed=false;
 logEvent('worker_started',{concurrency:settings.concurrency});
 try{
  while(!shutdown.signal.aborted){
   if(Date.now()>=nextPulse){
    nextPulse=Date.now()+30_000;
    try {
     const {error}=await db.rpc('note_worker_pulse',{p_worker:workerId,p_configured:provider.configured});
     if(error) throw Error('Pulse unavailable.');
     if(pulseFailed) logEvent('pulse_recovered');
     pulseFailed=false;
    } catch {
     if(!pulseFailed) logEvent('pulse_unavailable',{},'error');
     pulseFailed=true;
    }
   }
   if(active.size<settings.concurrency){
    try{
     const {data,error}=await db.rpc('claim_processing_job',{p_worker_id:workerId});
     if(error) throw Error('Queue unavailable.');
     if(queueFailures) logEvent('queue_recovered');
     queueFailures=0;
     if(data&&!shutdown.signal.aborted){
      const job=data as ClaimedJob;
      const fields={jobId:job.id,generation:job.attempts};
      logEvent('job_started',fields);
      const task=processJob(db,job,provider,{beforeAiCall,signal:shutdown.signal})
        .catch(()=>logEvent('job_write_failed',fields,'error')).finally(()=>active.delete(task));
      active.add(task);continue;
     }
    }catch{
     if(!queueFailures) logEvent('queue_unavailable',{},'error');
     queueFailures=Math.min(5,queueFailures+1);
    }
   }
   await wait(500*2**queueFailures,shutdown.signal).catch(()=>{});
  }
 }finally{
  await Promise.allSettled([...active]);
  process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
  logEvent('worker_stopped');
 }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 await runWorker().catch(()=>{logEvent('worker_start_failed',{},'error');process.exitCode=1;});
}
