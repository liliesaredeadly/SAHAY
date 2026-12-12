import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {assignRescue, listRescueTasks, readRescueTracking, revokeRescue, seedDemoRescueTracking,
  setDemoRescueTrackingActive, setRescueStatus, setVictimAccess, stopRescueLocation, writeRescueFix} from '../components/rescue-tracking-data';
import {stopLocation, writeFix} from '../components/report-location-data';
import {readResponderLocation, shareResponderLocation} from '../components/responder-location-data';

const {rpc} = vi.hoisted(() => ({rpc: vi.fn()}));
vi.mock('../lib/supabase/browser', () => ({createClient: () => ({rpc})}));

const owner = crypto.randomUUID();
let report: string;
const start = Date.parse('2026-12-11T12:00:00Z');
const signal = new AbortController().signal;
const fix = {latitude:12, longitude:34, accuracy:20, timestamp:start};
const consent = {id:crypto.randomUUID(), base:0, assignmentRevision:1, start};
function record() {
  return {reportId:report, active:true, assignmentRevision:1, controlVersion:0, sessionVersion:0,
    assignment:{responderId:owner,teamName:'River team',status:'on_the_way',assignedAt:new Date(start).toISOString()},
    teamPoint:null, victimPoint:null, destination:null, victimAccess:{allowed:false,canAllow:false,expiresAt:null},
    permissions:{canAssign:false,canGrant:false,canPublish:true}};
}
beforeEach(() => {report=crypto.randomUUID(); rpc.mockReset(); vi.useFakeTimers(); vi.setSystemTime(start);});
afterEach(() => vi.useRealTimers());

it('binds all writes to their explicit counters, session, actor-neutral report and abort signal', async () => {
  const abortSignal = vi.fn().mockResolvedValue({data:record(),error:null});
  rpc.mockImplementation(() => Object.assign(Promise.resolve({data:record(),error:null}),{abortSignal}));
  await readRescueTracking(report,false);
  await assignRescue(report,false,0,' team@example.test ',' River team ',true);
  await revokeRescue(report,false,1);
  await setRescueStatus(report,false,1,5,'arrived');
  await writeRescueFix(report,false,consent,fix,true,signal);
  await stopRescueLocation(report,false,consent);
  await setVictimAccess(report,false,1,true,8,consent.id);
  expect(rpc.mock.calls).toEqual([
    ['read_rescue_tracking',{p_report_id:report}],
    ['change_rescue_assignment',{p_report_id:report,p_assignment_revision:0,p_action:'assign',p_email:'team@example.test',p_team_name:'River team',p_confirmed:true}],
    ['change_rescue_assignment',{p_report_id:report,p_assignment_revision:1,p_action:'revoke'}],
    ['change_rescue_status',{p_report_id:report,p_assignment_revision:1,p_control_version:5,p_status:'arrived'}],
    ['change_rescue_location',{p_report_id:report,p_assignment_revision:1,p_session_id:consent.id,p_base_version:0,p_action:'update',
      p_started_at:'2026-12-11T12:00:00.000Z',p_captured_at:'2026-12-11T12:00:00.000Z',p_latitude:12,p_longitude:34,p_accuracy:20}],
    ['change_rescue_location',{p_report_id:report,p_assignment_revision:1,p_session_id:consent.id,p_base_version:0,p_action:'stop'}],
    ['change_rescue_victim_access',{p_report_id:report,p_assignment_revision:1,p_allow:true,p_location_version:8,p_session_id:consent.id}],
  ]);
  expect(abortSignal).toHaveBeenCalledWith(signal);
  rpc.mockResolvedValue({data:[],error:null});
  await expect(listRescueTasks(false)).resolves.toEqual([]);
  expect(rpc).toHaveBeenLastCalledWith('list_my_rescue_assignments',{});
});

it('fails closed for the wrong report, malformed coordinates/permissions and provider details', async () => {
  for (const change of [{reportId:crypto.randomUUID()},{teamPoint:{latitude:1,longitude:Infinity}},
    {permissions:{canAssign:'false',canGrant:true,canPublish:true}}]) {
    rpc.mockResolvedValue({data:{...record(),...change},error:null});
    await expect(readRescueTracking(report,false)).rejects.toMatchObject({code:'UNAVAILABLE'});
  }
  rpc.mockResolvedValue({data:null,error:{message:'unexpected private details',code:'P0001'}});
  await expect(readRescueTracking(report,false)).rejects.not.toThrow('unexpected private details');
  rpc.mockRejectedValue(new Error('private transport payload'));
  await expect(listRescueTasks(false)).rejects.toMatchObject({code:'UNAVAILABLE'});
});

it('accepts the full PostgreSQL UUID format used by existing reports and accounts', async () => {
  report='33333333-3333-3333-3333-333333333333';
  const response=record();
  rpc.mockResolvedValue({data:response,error:null});
  expect(await readRescueTracking(report,false)).toEqual(response);
});

it('rejects stale, impossible or future fixes before making a request', async () => {
  for (const bad of [{timestamp:start-60_001},{timestamp:start+5_001},{latitude:NaN},{longitude:181},{accuracy:-1}]) {
    await expect(writeRescueFix(report,false,consent,{...fix,...bad},false,signal)).rejects.toMatchObject({code:'INVALID_FIX'});
  }
  expect(rpc).not.toHaveBeenCalled();
});

it('tombstones an unacknowledged start and fences an old assignment', async () => {
  const initial = seedDemoRescueTracking(report,{responderId:owner,teamName:'River team'});
  const local = {...consent,base:initial.sessionVersion,assignmentRevision:initial.assignmentRevision};
  const stopped = await stopRescueLocation(report,true,local);
  expect(stopped.sessionVersion).toBeGreaterThan(local.base);
  await expect(writeRescueFix(report,true,local,fix,false,signal)).rejects.toMatchObject({code:'SHARE_CHANGED'});
  await revokeRescue(report,true,local.assignmentRevision);
  await expect(writeRescueFix(report,true,local,fix,false,signal)).rejects.toMatchObject({code:'VERSION_CONFLICT'});
});

it('keeps a fixed expiry and control version across idempotent starts and later updates', async () => {
  const initial = seedDemoRescueTracking(report,{responderId:owner});
  const local = {...consent,base:initial.sessionVersion,assignmentRevision:initial.assignmentRevision};
  const first = await writeRescueFix(report,true,local,fix,false,signal);
  expect(await writeRescueFix(report,true,local,fix,false,signal)).toEqual(first);
  vi.advanceTimersByTime(60_000);
  const fresh = await writeRescueFix(report,true,local,{...fix,timestamp:Date.now()},true,signal);
  expect(fresh.teamPoint?.expiresAt).toBe('2026-12-11T12:15:00.000Z');
  expect([fresh.controlVersion,fresh.sessionVersion]).toEqual([initial.controlVersion,local.base+1]);
  await expect(writeRescueFix(report,true,local,fix,true,signal)).rejects.toMatchObject({code:'INVALID_FIX'});
  vi.advanceTimersByTime(14*60_000);
  expect((await readRescueTracking(report,true)).teamPoint).toBeNull();
});

it('requires the acknowledged victim session and invalidates a grant on a new session', async () => {
  const initial = seedDemoRescueTracking(report,{responderId:owner});
  const victim = {id:crypto.randomUUID(),base:0,mode:'once' as const,start};
  await writeFix(report,true,victim,fix,false,signal);
  expect((await readRescueTracking(report,true)).victimAccess.canAllow).toBe(true);
  await expect(setVictimAccess(report,true,initial.assignmentRevision,true,1,crypto.randomUUID())).rejects.toMatchObject({code:'INVALID_GRANT'});
  expect((await setVictimAccess(report,true,initial.assignmentRevision,true,1,victim.id)).victimAccess.allowed).toBe(true);
  const expiry=(await readRescueTracking(report,true)).victimAccess.expiresAt;
  vi.advanceTimersByTime(1000);
  expect((await setVictimAccess(report,true,initial.assignmentRevision,true,1,victim.id)).victimAccess.expiresAt).toBe(expiry);
  await setVictimAccess(report,true,initial.assignmentRevision,false);
  expect((await readRescueTracking(report,true)).victimAccess).toMatchObject({allowed:false,canAllow:false});
  await expect(setVictimAccess(report,true,initial.assignmentRevision,true,1,victim.id)).rejects.toMatchObject({code:'INVALID_GRANT'});
  await stopLocation(report,true,victim);
  await writeFix(report,true,{...victim,id:crypto.randomUUID(),base:2},fix,false,signal);
  expect((await readRescueTracking(report,true)).victimAccess).toMatchObject({allowed:false,canAllow:true});
});

it('fences a synthetic manual point on assignment, including a stale editor saving after the team is assigned',async()=>{
  const manual={teamName:'Manual team',status:'on_the_way' as const,latitude:12,longitude:34,confirmed:true};
  const prior=await shareResponderLocation(report,true,0,manual);
  const assigned=await assignRescue(report,true,0,'team@example.test','Assigned team',true);
  const cleared=await readResponderLocation(report,true);
  expect(cleared.marker).toBeNull();
  expect(cleared.version).toBeGreaterThan(prior.version);
  await expect(shareResponderLocation(report,true,cleared.version,manual)).rejects.toThrow();
  await revokeRescue(report,true,assigned.assignmentRevision);
  const unassigned=await readResponderLocation(report,true);
  expect(unassigned.marker).toBeNull();
  expect((await shareResponderLocation(report,true,unassigned.version,manual)).marker?.teamName).toBe('Manual team');
});
it.each([false,true])('clears the assignment, GPS and old victim grant on a demo close or relink (reset=%s)',async(reset)=>{
  const initial=seedDemoRescueTracking(report,{responderId:owner});
  const victim={id:crypto.randomUUID(),base:0,mode:'once' as const,start};
  await writeFix(report,true,victim,fix,false,signal);
  await setVictimAccess(report,true,initial.assignmentRevision,true,1,victim.id);
  const live=await writeRescueFix(report,true,{...consent,base:initial.sessionVersion,assignmentRevision:initial.assignmentRevision},fix,false,signal);
  setDemoRescueTrackingActive(report,reset,reset);
  const cleared=await readRescueTracking(report,true);
  expect(cleared.assignmentRevision).toBeGreaterThan(live.assignmentRevision);
  expect(cleared.sessionVersion).toBeGreaterThan(live.sessionVersion);
  expect(cleared).toMatchObject({active:reset,assignment:null,teamPoint:null,victimPoint:null,victimAccess:{allowed:false}});
  expect((await listRescueTasks(true)).some(task=>task.reportId===report)).toBe(false);
  setDemoRescueTrackingActive(report,true);
  const reassigned=await assignRescue(report,true,cleared.assignmentRevision,'team@example.test','New team',true);
  expect(reassigned.victimPoint).toBeNull();
  await expect(setVictimAccess(report,true,reassigned.assignmentRevision,true,1,victim.id)).rejects.toMatchObject({code:'INVALID_GRANT'});
  await stopLocation(report,true,victim);
  const fresh=await writeFix(report,true,{...victim,id:crypto.randomUUID(),base:2},fix,false,signal);
  expect((await setVictimAccess(report,true,reassigned.assignmentRevision,true,fresh.version,fresh.marker!.sessionId!)).victimAccess.allowed).toBe(true);
});
