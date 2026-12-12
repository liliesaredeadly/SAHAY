import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore, type Store } from './store';
import type { PipelineResult } from '../../../packages/core/src/types';

function pipelineResult(overrides:Partial<PipelineResult>={}):PipelineResult {
  return {extraction:{languages:['en'],location:'Ward 4 school',people:3,peopleText:'3 people',injuries:null,resources:['boat'],urgency:'high',confidence:.8,reason:'Rescue requested',evidence:[{field:'location',quote:'Ward 4 school'}],observations:[]},priority:'high',reason:'Rescue requested',confidence:.8,flags:[],suggestions:[{team:'Synthetic Water Rescue Team',resources:['boat'],rationale:'Review request',availability:'unknown'}],trace:[],model:'fixture',...overrides};
}

describe('durable report boundary', () => {
  let directory: string;
  let store: Store;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'sahay-store-'));
    store = await createStore({dataDir: directory});
    await store.ensureSession('session-one');
    await store.ensureSession('session-two');
  });
  afterEach(async () => { await store?.close(); await rm(directory, {recursive: true, force: true}); });

  it('persists an acknowledged report and its pending job across reopen', async () => {
    const report = await store.createReport('session-one', {message:'Six people trapped. Location unknown.',idempotencyKey:'first'});
    await store.close();
    store = await createStore({dataDir: directory});
    expect((await store.getReport('session-one', report.id))?.message).toBe('Six people trapped. Location unknown.');
    expect((await store.claimJob())?.reportId).toBe(report.id);
  });
  it('isolates reports and idempotency keys by session', async () => {
    const first = await store.createReport('session-one',{message:'Help',idempotencyKey:'same'});
    const retry = await store.createReport('session-one',{message:'Help',idempotencyKey:'same'});
    const other = await store.createReport('session-two',{message:'Help',idempotencyKey:'same'});
    expect(retry.id).toBe(first.id);
    expect(other.id).not.toBe(first.id);
    expect(await store.getReport('session-two',first.id)).toBeNull();
    expect((await store.listReports('session-two')).reports).toHaveLength(1);
  });
  it('refuses stale review actions and requires assessment before confirmation', async () => {
    const first=await store.createReport('session-one',{message:'Need help'});
    await expect(store.review('session-one',first.id,{action:'confirm',version:first.version})).rejects.toMatchObject({code:'ASSESSMENT_REQUIRED'});
    const changed=await store.review('session-one',first.id,{action:'edit',version:first.version,assessment:{priority:'critical',location:null,people:null,injuries:null,resources:null,reason:'Operator assessed source; location remains unknown.'}});
    await expect(store.review('session-one',first.id,{action:'note',version:first.version,note:'stale'})).rejects.toMatchObject({code:'VERSION_CONFLICT'});
    const confirmed=await store.review('session-one',first.id,{action:'confirm',version:changed.version});
    expect(confirmed.verificationStatus).toBe('operator_reviewed');
    expect(confirmed.verifiedLocation).toBeNull();
    expect(confirmed.message).toBe('Need help');
  });
  it('preserves operator decisions when a delayed AI result arrives', async () => {
    const report=await store.createReport('session-one',{message:'Help'});
    const edited=await store.review('session-one',report.id,{action:'edit',version:report.version,assessment:{priority:'high',location:'Operator supplied landmark',people:null,injuries:null,resources:null,reason:'Operator review'}});
    await store.review('session-one',report.id,{action:'confirm',version:edited.version});
    const result:PipelineResult={extraction:{languages:['en'],location:null,people:null,peopleText:null,injuries:null,resources:null,urgency:'low',confidence:.5,reason:'Unknown',evidence:[],observations:[]},priority:'low',reason:'AI suggestion',confidence:.5,flags:['missing_location'],suggestions:[],trace:[],model:'fixture'};
    await store.applyPipeline('session-one',report.id,result);
    const latest=await store.getReport('session-one',report.id);
    expect(latest?.priority).toBe('high');
    expect(latest?.verificationStatus).toBe('operator_reviewed');
    expect(latest?.assessment?.location).toBe('Operator supplied landmark');
    expect(latest?.extraction?.location).toBeNull();
  });
  it('preserves directly confirmed AI triage when analysis runs again',async()=>{
    const report=await store.createReport('session-one',{message:'Ward 4 school: 3 people need a boat'});
    const first=pipelineResult();
    await store.applyPipeline('session-one',report.id,first);
    const analyzed=(await store.getReport('session-one',report.id))!;
    await store.review('session-one',report.id,{action:'confirm',version:analyzed.version});
    await store.applyPipeline('session-one',report.id,pipelineResult({priority:'low',reason:'Changed model response',suggestions:[]}));
    const latest=(await store.getReport('session-one',report.id))!;
    expect(latest.priority).toBe(first.priority);
    expect(latest.reason).toBe(first.reason);
    expect(latest.suggestions).toEqual(first.suggestions);
    expect(latest.assessment).toMatchObject({priority:first.priority,reason:first.reason,location:first.extraction.location,people:first.extraction.people});
    expect(latest.verificationStatus).toBe('operator_reviewed');
  });
  it.each([null,'   '])('rejects grouping with only manual location assessments and source location %s',async reportedLocation=>{
    const reports=[];
    for(let index=0;index<2;index++){
      const report=await store.createReport('session-one',{message:'Need help',reportedLocation});
      reports.push(await store.review('session-one',report.id,{action:'edit',version:report.version,assessment:{priority:'high',location:'Ward 4 school',people:null,injuries:null,resources:null,reason:'Operator review'}}));
    }
    await expect(store.confirmGroup('session-one',reports.map(report=>report.id))).rejects.toMatchObject({code:'LOCATION_REQUIRED'});
    expect((await store.getReport('session-one',reports[0].id))?.groupId).toBeNull();
  });
  it('keeps conflicting source locations from being hidden by matching assessments',async()=>{
    const reports=[];
    for(const reportedLocation of ['Ward 4 school','Ward 5 school']){
      const report=await store.createReport('session-one',{message:'Need help',reportedLocation});
      reports.push(await store.review('session-one',report.id,{action:'edit',version:report.version,assessment:{priority:'high',location:'Ward 4 school',people:null,injuries:null,resources:null,reason:'Operator review'}}));
    }
    await expect(store.confirmGroup('session-one',reports.map(report=>report.id))).rejects.toMatchObject({code:'LOCATION_CONFLICT'});
  });
  it('recovers expired leases without acknowledging the same job twice',async()=>{
    const report=await store.createReport('session-one',{message:'Help'});
    const job=await store.claimJob(1000,100);
    expect(job?.reportId).toBe(report.id);
    expect(await store.claimJob(1050,100)).toBeNull();
    expect((await store.claimJob(Date.now(),120000))?.reportId).toBe(report.id);
  });
  it.each(['analysis','failure','processing','media','duplicates'] as const)('ignores stale worker %s updates after another claim',async operation=>{
    const report=await store.createReport('session-one',{message:'Ward 4 school: help'});
    const stale=(await store.claimJob(1000,100))!;
    const current=(await store.claimJob(Date.now(),120000))!;
    expect(await store.applyPipeline('session-one',report.id,pipelineResult(),current)).toBe(true);
    const before=(await store.getReport('session-one',report.id))!;
    const auditBefore=await store.audit('session-one',report.id);
    let accepted:boolean;
    if(operation==='analysis')accepted=await store.applyPipeline('session-one',report.id,pipelineResult({priority:'low'}),stale);
    else if(operation==='failure')accepted=await store.failReport('session-one',report.id,'Old claim failed',stale);
    else if(operation==='processing')accepted=await store.markProcessing('session-one',report.id,stale);
    else if(operation==='media')accepted=await store.updateMedia('session-one',report.id,{id:'old-media',status:'ready',fileName:'clip.mp4',mime:'video/mp4',bytes:10,durationSeconds:1,url:'/old',error:null},'ready/old.mp4',stale);
    else accepted=await store.setDuplicateCandidates('session-one',report.id,['old-candidate'],stale);
    expect(await store.getReport('session-one',report.id)).toEqual(before);
    expect(await store.audit('session-one',report.id)).toEqual(auditBefore);
    expect((await store.rawMedia('session-one',report.id))?.readyKey).toBeNull();
    expect(accepted).toBe(false);
  });
  it.each(['complete','retry','dead'] as const)('ignores stale worker %s job transitions',async operation=>{
    const report=await store.createReport('session-one',{message:'Help'});
    const stale=(await store.claimJob(1000,100))!;
    const current=(await store.claimJob(Date.now(),120000))!;
    if(operation==='complete')await store.completeJob(stale.id,stale.attempts);
    else if(operation==='retry')await store.retryJob(stale.id,0,'Old claim retry',stale.attempts);
    else await store.deadJob(stale.id,'Old claim failure',stale.attempts);
    const [row]=await store.db.q('SELECT state,attempts FROM jobs WHERE report_id=$1',[report.id]);
    expect(row).toMatchObject({state:'processing',attempts:current.attempts});
  });
  it('recognizes only the current claim for its own report and session',async()=>{
    await store.createReport('session-one',{message:'Help'});
    const stale=(await store.claimJob(1000,100))!;
    const current=(await store.claimJob(Date.now(),120000))!;
    expect(await store.isJobCurrent(stale)).toBe(false);
    expect(await store.isJobCurrent({...current,sessionId:'session-two'})).toBe(false);
    expect(await store.isJobCurrent(current)).toBe(true);
    await store.completeJob(current.id,current.attempts);
    expect(await store.isJobCurrent(current)).toBe(false);
  });
  it('accepts current worker changes while refusing a claim belonging to another report',async()=>{
    const report=await store.createReport('session-one',{message:'Help'});
    const job=(await store.claimJob())!;
    const other=await store.createReport('session-two',{message:'Other session'});
    expect(await store.markProcessing('session-two',other.id,job)).toBe(false);
    expect(await store.markProcessing('session-one',report.id,job)).toBe(true);
    expect((await store.getReport('session-one',report.id))?.processingStatus).toBe('processing');
    expect(await store.updateMedia('session-one',report.id,{id:'current-media',status:'ready',fileName:'clip.mp4',mime:'video/mp4',bytes:10,durationSeconds:1,url:'/current',error:null},'ready/current.mp4',job)).toBe(true);
    expect((await store.rawMedia('session-one',report.id))?.readyKey).toBe('ready/current.mp4');
    expect(await store.setDuplicateCandidates('session-one',report.id,['current-candidate'],job)).toBe(true);
    expect((await store.getReport('session-one',report.id))?.duplicateCandidateIds).toEqual(['current-candidate']);
  });
  it('keeps claim generations monotonic while manual retry resets the retry allowance',async()=>{
    const report=await store.createReport('session-one',{message:'Help'});
    const first=(await store.claimJob(Date.now(),120000))!;
    expect(first.retryCount).toBe(1);
    await store.retryJob(first.id,0,'Retryable failure',first.attempts);
    const second=(await store.claimJob(Date.now(),120000))!;
    expect(second.retryCount).toBe(2);
    await store.failReport('session-one',report.id,'Manual retry needed',second);
    await store.deadJob(second.id,'Manual retry needed',second.attempts);
    const failed=(await store.getReport('session-one',report.id))!;
    await store.retryReport('session-one',report.id,failed.version);
    const retried=(await store.claimJob())!;
    expect(retried.attempts).toBe(second.attempts+1);
    expect(retried.retryCount).toBe(1);
    expect(await store.isJobCurrent(first)).toBe(false);
  });
  it('upgrades an existing jobs table with a separate retry counter',async()=>{
    await store.db.q('DROP TABLE jobs');
    await store.db.q('CREATE TABLE jobs (id TEXT PRIMARY KEY, report_id TEXT NOT NULL UNIQUE REFERENCES reports(id) ON DELETE CASCADE, session_id TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL, available_at BIGINT NOT NULL, lease_until BIGINT NOT NULL, last_error TEXT)');
    await store.close();
    store=await createStore({dataDir:directory});
    await store.createReport('session-one',{message:'Help'});
    expect((await store.claimJob())?.retryCount).toBe(1);
  });
  it('records rejection and undo while retaining the report',async()=>{
    const report=await store.createReport('session-one',{message:'Fictional example'});
    const rejected=await store.review('session-one',report.id,{action:'reject',version:report.version,reason:'Operator identified a drill.'});
    expect(rejected.verificationStatus).toBe('rejected');
    const restored=await store.review('session-one',report.id,{action:'undo',version:rejected.version});
    expect(restored.verificationStatus).toBe('needs_verification');
    expect((await store.audit('session-one',report.id)).map(item=>item.action)).toContain('reject');
  });
  it('pages repeated SQL cursor parameters without repeating reports',async()=>{
    await store.createReport('session-one',{message:'First'});
    await store.createReport('session-one',{message:'Second'});
    const page=await store.listReports('session-one',{limit:1});
    const next=await store.listReports('session-one',{limit:1,cursor:page.nextCursor!});
    expect(next.reports).toHaveLength(1);
    expect(next.reports[0].id).not.toBe(page.reports[0].id);
    expect(await store.pendingJobs()).toHaveLength(2);
  });
});
