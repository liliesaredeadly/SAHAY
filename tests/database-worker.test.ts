import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore, type Store } from '../apps/api/src/store';
import { createStorage } from '../apps/api/src/storage';
import { loadConfig } from '../apps/api/src/config';
import { startWorker } from '../apps/worker/src/worker';
import * as media from '../apps/api/src/media';
import type { PipelineResult, ProviderResponse } from '../packages/core/src/types';

let directory:string,store:Store,worker:Awaited<ReturnType<typeof startWorker>>|undefined;
afterEach(async()=>{await worker?.close();await store?.close();if(directory)await rm(directory,{recursive:true,force:true});});

it('contains job transition failures and continues polling other jobs',async()=>{
  const failure=new Error('Synthetic database diagnostic with private text');
  const claimJob=vi.fn().mockResolvedValue(null);
  for(const id of ['write-failed','stale','queue-failed','next'])claimJob.mockResolvedValueOnce({id,sessionId:'offline',reportId:id,attempts:1});
  const completeJob=vi.fn().mockResolvedValue(true);
  const fixtureStore={claimJob,completeJob,deadJob:vi.fn().mockRejectedValue(failure),
    failReport:vi.fn().mockRejectedValueOnce(failure).mockResolvedValueOnce(false).mockResolvedValue(true),
    getReport:vi.fn().mockRejectedValueOnce(failure).mockRejectedValueOnce(failure).mockRejectedValueOnce(failure).mockResolvedValue(null)};
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  directory=await mkdtemp(join(tmpdir(),'sahay-worker-transition-'));
  const config=await loadConfig({dataDir:directory,workerConcurrency:1,aiRequestsPerMinute:10,redisUrl:'',
    provider:{name:'fixture',model:'fixture',configured:false,supportsVideo:false,generate:vi.fn()}});
  try {
    const runner=await startWorker({store:fixtureStore as unknown as Store,storage:createStorage(config),config});
    try {await vi.waitFor(()=>expect(completeJob).toHaveBeenCalledWith('next',1),{timeout:4500});}
    finally {await runner.close();}
    expect(fixtureStore.deadJob.mock.calls).toEqual([['queue-failed','Analysis could not complete. Manual review remains available.',1]]);
    expect(log.mock.calls).toEqual([['Worker job state could not be saved. The queue will recover the lease.']]);
  } finally {log.mockRestore();}
});

it('only records safe messages for media exceptions in retry and terminal state', async () => {
  directory = await mkdtemp(join(tmpdir(), 'sahay-worker-private-error-'));
  const job = { id: 'media', sessionId: 'offline', reportId: 'report', attempts: 2, retryCount: 1 };
  const failure = Object.assign(new Error('private path and upstream diagnostic'), { code: 'SYNTHETIC' });
  const normalize = vi.spyOn(media, 'normalizeVideo').mockRejectedValueOnce(Object.assign(new Error(failure.message), {
    code: failure.code, retryable: true,
  })).mockRejectedValueOnce(failure);
  const fixtureStore = {
    claimJob: vi.fn().mockResolvedValueOnce(job).mockResolvedValueOnce({...job, attempts: 3}).mockResolvedValue(null),
    getReport: vi.fn().mockResolvedValue({ media: {status: 'uploaded'} }),
    markProcessing: vi.fn().mockResolvedValue(true), rawMedia: vi.fn().mockResolvedValue({rawKey: 'fixture'}),
    updateMedia: vi.fn().mockResolvedValue(true), retryJob: vi.fn().mockResolvedValue(true),
    failReport: vi.fn().mockResolvedValue(true), deadJob: vi.fn().mockResolvedValue(true),
  };
  const config = await loadConfig({dataDir: directory, workerConcurrency: 1, redisUrl: '',
    provider: {name:'fixture', model:'fixture', configured:false, supportsVideo:false, generate:vi.fn()}});
  const storage = {...createStorage(config), materialize: async () => ({path: 'source', cleanup: async () => {}})};
  try {
    const runner = await startWorker({store: fixtureStore as unknown as Store, storage, config});
    try {await vi.waitFor(() => expect(fixtureStore.deadJob).toHaveBeenCalled(), {timeout: 4000});}
    finally {await runner.close();}
    const rejected = fixtureStore.updateMedia.mock.calls.map(args => args[2]).filter(record => record.status === 'rejected');
    expect(rejected.length).toBeGreaterThan(0);
    expect(rejected.every(record => record.error === 'The video could not be validated.')).toBe(true);
    const safe = 'Analysis could not complete. Manual review remains available.';
    expect(fixtureStore.retryJob).toHaveBeenCalledWith(job.id, 4000, safe, 2);
    expect(fixtureStore.failReport).toHaveBeenCalledWith(job.sessionId, job.reportId, safe, {...job, attempts: 3});
    expect(fixtureStore.deadJob).toHaveBeenCalledWith(job.id, safe, 3);
  } finally {normalize.mockRestore();}
});

it.each([
  ['flagged', 'normalize'], ['ENOSPC', 'normalize'], ['EACCES', 'normalize'],
  ['flagged', 'store'], ['ENOSPC', 'store'], ['EACCES', 'store'],
] as const)('retries infrastructure %s failures during %s without rejecting valid media', async (code, phase) => {
  directory = await mkdtemp(join(tmpdir(), 'sahay-worker-retry-media-'));
  const job = {id:'media', sessionId:'offline', reportId:'report', attempts:2, retryCount:1};
  const failure = Object.assign(new Error('Synthetic storage unavailable'),
    code === 'flagged' ? {retryable:true} : {code});
  const normalize = vi.spyOn(media, 'normalizeVideo');
  if (phase === 'normalize') normalize.mockRejectedValueOnce(failure);
  else normalize.mockResolvedValueOnce({mime:'video/mp4', durationSeconds:1, bytes:20});
  const fixtureStore = {
    claimJob:vi.fn().mockResolvedValueOnce(job).mockResolvedValue(null),
    getReport:vi.fn().mockResolvedValue({media:{status:'uploaded'}}),
    markProcessing:vi.fn().mockResolvedValue(true), rawMedia:vi.fn().mockResolvedValue({rawKey:'fixture'}),
    updateMedia:vi.fn().mockResolvedValue(true), retryJob:vi.fn().mockResolvedValue(true),
    failReport:vi.fn().mockResolvedValue(true), deadJob:vi.fn().mockResolvedValue(true),
  };
  const config = await loadConfig({dataDir:directory, workerConcurrency:1, redisUrl:'',
    provider:{name:'fixture', model:'fixture', configured:false, supportsVideo:false, generate:vi.fn()}});
  const cleanup = vi.fn(async()=>{});
  const storage = {...createStorage(config), materialize:async()=>({path:'source', cleanup}),
    putFile:vi.fn().mockRejectedValue(failure), delete:vi.fn(async()=>{})};
  try {
    const runner = await startWorker({store:fixtureStore as unknown as Store, storage, config});
    try {await vi.waitFor(()=>expect(fixtureStore.retryJob.mock.calls.length + fixtureStore.deadJob.mock.calls.length).toBe(1));}
    finally {await runner.close();}
    expect(fixtureStore.retryJob).toHaveBeenCalledWith(job.id,4000,
      'Analysis could not complete. Manual review remains available.',job.attempts);
    expect(fixtureStore.updateMedia.mock.calls.some(args=>args[2].status === 'rejected')).toBe(false);
    expect(fixtureStore.failReport).not.toHaveBeenCalled();
    expect(fixtureStore.deadJob).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(config.provider.generate).not.toHaveBeenCalled();
  } finally {normalize.mockRestore();}
});

it('does not let an old worker response overwrite or acknowledge a replacement database claim',async()=>{
  directory=await mkdtemp(join(tmpdir(),'sahay-worker-fence-'));
  store=await createStore({dataDir:directory});await store.ensureSession('worker-session');
  const report=await store.createReport('worker-session',{message:'We are safe now.'});
  let respond!:(value:ProviderResponse)=>void,started!:()=>void;
  const inProvider=new Promise<void>(resolve=>{started=resolve;});
  const provider={name:'fixture',model:'fixture',configured:true,supportsVideo:true,generate:async()=>{started();return new Promise<ProviderResponse>(resolve=>{respond=resolve;});}};
  const config=await loadConfig({dataDir:directory,provider,workerConcurrency:1,maxAiCalls:25});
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
