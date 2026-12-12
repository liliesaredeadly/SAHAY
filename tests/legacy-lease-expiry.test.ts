import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createStore,type Store} from '../apps/api/src/store';
import {loadConfig} from '../apps/api/src/config';
let store:Store,directory:string;
beforeEach(async()=>{directory=await mkdtemp(join(tmpdir(),'sahay-expired-'));store=await createStore({dataDir:directory});await store.ensureSession('owner');});
afterEach(async()=>{vi.unstubAllEnvs();await store.close();await rm(directory,{recursive:true,force:true});});
it.each([undefined,'Infinity','1000'])('does not silently authorize a legacy budget when configuration is %s',async value=>{
 vi.stubEnv('AI_MAX_CALLS',value);
 const config=await loadConfig({dataDir:directory,sessionSecret:'fixture-secret-over-thirty-two-characters',provider:{name:'fixture',model:'fixture',configured:false,supportsVideo:false,generate:async()=>{throw Error('No calls');}}});
 expect(config.maxAiCalls).toBe(0);
});
it('refuses to revive or acknowledge an expired claim before any replacement exists',async()=>{
 await store.createReport('owner',{message:'Need help'});const job=(await store.claimJob())!;
 await store.db.q('UPDATE jobs SET lease_until=0 WHERE id=$1',[job.id]);
 expect(await store.isJobCurrent(job)).toBe(false);
 expect(await store.heartbeatJob(job.id,job.attempts)).toBe(false);
 expect(await store.completeJob(job.id,job.attempts)).toBe(false);
 expect(await store.retryJob(job.id,0,'old',job.attempts)).toBe(false);
 expect(await store.deadJob(job.id,'old',job.attempts)).toBe(false);
});
it('fences expired report/media/candidate changes and paid reservations',async()=>{
 const report=await store.createReport('owner',{message:'Need help'});const job=(await store.claimJob())!;
 await store.db.q('UPDATE jobs SET lease_until=0 WHERE id=$1',[job.id]);
 expect(await store.markProcessing('owner',report.id,job)).toBe(false);
 expect(await store.failReport('owner',report.id,'old',job)).toBe(false);
 expect(await store.setDuplicateCandidates('owner',report.id,['other'],job)).toBe(false);
 expect(await store.updateMedia('owner',report.id,{id:'x',status:'ready',fileName:'x',mime:'video/mp4',bytes:4,durationSeconds:1,url:'/x',error:null},'ready/x.mp4',job)).toBe(false);
 await expect(store.reserveAiCall(25,job)).rejects.toMatchObject({code:'CLAIM_EXPIRED'});
 expect((await store.db.q('SELECT count FROM usage_counters')).length).toBe(0);
 expect((await store.getReport('owner',report.id))?.processingStatus).toBe('queued');
});
