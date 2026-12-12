import {expect,it,vi} from 'vitest';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createStore} from '../apps/api/src/store';import {createStorage} from '../apps/api/src/storage';import {loadConfig} from '../apps/api/src/config';import {startWorker} from '../apps/worker/src/worker';
import type {ProviderInput,ProviderResponse} from '../packages/core/src/types';
it('cancels in-flight paid work on a lost legacy heartbeat and leaves source/authority for lease recovery',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sahay-heartbeat-')),store=await createStore({dataDir:directory});await store.ensureSession('owner');
 const report=await store.createReport('owner',{message:'Help'});
 let signal:AbortSignal|undefined,started!:()=>void,release!:()=>void;
 const inProvider=new Promise<void>(resolve=>{started=resolve;});
 const response:ProviderResponse={model:'fixture',latencyMs:0,data:{languages:['en'],location:null,people:null,peopleText:null,injuries:null,resources:null,urgency:'unassessed',confidence:.5,reason:'Unknown',evidence:[],observations:[]}};
 const provider={name:'fixture',model:'fixture',configured:true,supportsVideo:false,generate:async(input:ProviderInput)=>{signal=input.signal;started();return new Promise<ProviderResponse>((resolve,reject)=>{release=()=>resolve(response);signal?.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});});}};
 const config=await loadConfig({dataDir:directory,provider,maxAiCalls:25,workerConcurrency:1,redisUrl:''});
 vi.useFakeTimers();const heartbeat=vi.spyOn(store,'heartbeatJob').mockResolvedValue(false);
 const worker=await startWorker({store,storage:createStorage({dataDir:directory}),config});
 try{
  await inProvider;await vi.advanceTimersByTimeAsync(30_000);
  expect(signal?.aborted).toBe(true);
  expect(await store.getReport('owner',report.id)).toMatchObject({message:'Help',model:null,processingStatus:'processing'});
 }finally{release?.();await worker.close();heartbeat.mockRestore();vi.useRealTimers();await store.close();await rm(directory,{recursive:true,force:true});}
});
