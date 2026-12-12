import dotenv from 'dotenv';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {configuredProvider} from '../domains/intelligence/provider';
import {processJob,type ClaimedJob} from './process-job';
import {logEvent} from '../lib/operations/log';
import {runWeatherNotifications} from './weather-notifications';
import {cleanupCancelledMedia} from './cancelled-media-cleanup';
import {createServiceObserver,observationCode} from './service-observation';
import {effectiveAiLimit} from '../domains/intelligence/budget';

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
 let observe:ReturnType<typeof createServiceObserver>=async()=>{};
 const storagePrefix=new URL('/storage/v1/',url).href;
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(input,init)=>{
  const deadline=AbortSignal.timeout(60_000);
  const address=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  const storage=address.startsWith(storagePrefix);
  try {
   const response=await fetch(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,deadline]):deadline});
   if(storage)await observe('storage',response.ok,response.ok?'OK':response.status===429?'RATE_LIMITED':'HTTP_ERROR');
   return response;
  }catch(error){if(storage)await observe('storage',false,observationCode(error));throw error;}
 }}});
 observe=createServiceObserver(async(service,success,code)=>{
  const {error}=await db.rpc('note_service_observation',{p_service:service,p_success:success,p_code:code}).abortSignal(AbortSignal.timeout(2000));
  if(error)throw Error('Observation unavailable');
 });
 const workerId=randomUUID(),shutdown=new AbortController();
 const originalProvider=configuredProvider();
 const provider={...originalProvider,generate:async(input:Parameters<typeof originalProvider.generate>[0])=>{
  try{const response=await originalProvider.generate(input);await observe('provider',true);return response;}
  catch(error){await observe('provider',false,observationCode(error));throw error;}
 }};
 const settings=workerSettings(),beforeAiCall=createAiCallGate(settings.rpm);
 const active=new Set<Promise<void>>();
 const stop=()=>shutdown.abort();process.once('SIGINT',stop);process.once('SIGTERM',stop);
 const weather=runWeatherNotifications(db,shutdown.signal,observe);
 let nextPulse=0,queueFailures=0,pulseFailed=false;
 let nextLocationCleanup=0,locationCleanup:Promise<void>|null=null;
 let nextMediaCleanup=0,mediaCleanup:Promise<void>|null=null;
 logEvent('worker_started',{concurrency:settings.concurrency});
 try{
  while(!shutdown.signal.aborted){
   if(!mediaCleanup && Date.now()>=nextMediaCleanup){
    nextMediaCleanup=Date.now()+60_000;
    mediaCleanup=cleanupCancelledMedia(db,shutdown.signal)
      .catch(()=>{if(!shutdown.signal.aborted)console.error('Cancelled attachment cleanup unavailable');})
      .finally(()=>{mediaCleanup=null;});
   }
   if(!locationCleanup && Date.now()>=nextLocationCleanup){
    nextLocationCleanup=Date.now()+120_000;
    locationCleanup=Promise.all([
      db.rpc('erase_expired_reporter_fixes').abortSignal(shutdown.signal),
      db.rpc('erase_expired_responder_locations').abortSignal(shutdown.signal),
    ])
      .then(results=>{if(results.some(({error})=>error&&error.code!=='PGRST202')&&!shutdown.signal.aborted)console.error('Expired location cleanup unavailable');})
      .catch(()=>{}).finally(()=>{locationCleanup=null;});
   }
   if(Date.now()>=nextPulse){
    nextPulse=Date.now()+30_000;
    try {
     const {error}=await db.rpc('note_worker_readiness',{p_worker:workerId,p_configured:provider.configured,
       p_ai_limit:effectiveAiLimit(process.env),p_rpm:settings.rpm,p_concurrency:settings.concurrency});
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
  shutdown.abort();await Promise.allSettled([weather,locationCleanup,mediaCleanup]);
  await Promise.allSettled([...active]);
  process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
  logEvent('worker_stopped');
 }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 await runWorker().catch(()=>{logEvent('worker_start_failed',{},'error');process.exitCode=1;});
}
