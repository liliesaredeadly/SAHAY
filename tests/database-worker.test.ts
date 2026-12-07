import { afterEach, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore, type Store } from '../apps/api/src/store';
import { createStorage } from '../apps/api/src/storage';
import { loadConfig } from '../apps/api/src/config';
import { startWorker } from '../apps/worker/src/worker';
import type { PipelineResult, ProviderResponse } from '../packages/core/src/types';

let directory:string,store:Store,worker:Awaited<ReturnType<typeof startWorker>>|undefined;
afterEach(async()=>{await worker?.close();await store?.close();if(directory)await rm(directory,{recursive:true,force:true});});

it('does not let an old worker response overwrite or acknowledge a replacement database claim',async()=>{
  directory=await mkdtemp(join(tmpdir(),'sahay-worker-fence-'));
  store=await createStore({dataDir:directory});await store.ensureSession('worker-session');
  const report=await store.createReport('worker-session',{message:'We are safe now.'});
  let respond!:(value:ProviderResponse)=>void,started!:()=>void;
  const inProvider=new Promise<void>(resolve=>{started=resolve;});
  const provider={name:'fixture',model:'fixture',configured:true,supportsVideo:true,generate:async()=>{started();return new Promise<ProviderResponse>(resolve=>{respond=resolve;});}};
  const config=await loadConfig({dataDir:directory,provider,workerConcurrency:1});
  worker=await startWorker({store,storage:createStorage({dataDir:directory}),config});
  await inProvider;
  await store.db.q('UPDATE jobs SET lease_until=0 WHERE report_id=$1',[report.id]);
  const replacement=(await store.claimJob())!;
  const result:PipelineResult={extraction:{languages:['en'],location:null,people:null,peopleText:null,injuries:null,resources:null,urgency:'high',confidence:.8,reason:'New assessment',evidence:[],observations:[]},priority:'high',reason:'New assessment',confidence:.8,flags:[],suggestions:[],trace:[],model:'replacement'};
  await store.applyPipeline('worker-session',report.id,result,replacement);
  respond({data:{languages:['en'],location:null,people:null,peopleText:null,injuries:null,resources:null,urgency:'low',confidence:.9,reason:'Safe',evidence:[{field:'urgency',quote:'We are safe now.'}],observations:[]},model:'old-provider',latencyMs:0});
  await worker.close();worker=undefined;
  expect((await store.getReport('worker-session',report.id))?.model).toBe('replacement');
  expect(await store.isJobCurrent(replacement)).toBe(true);
});
