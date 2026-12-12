'use client';

import {z} from 'zod';
import {createClient} from '../lib/supabase/browser';
import {AuthenticationRequiredError} from '../lib/supabase/auth-failure';
import type {RescueConsent, RescueFix, RescueStatus, RescueTask, RescueTrackingState} from '../types/rescue-tracking';
import {liveDuration, readLocation} from './report-location-data';
import {setDemoResponderLocationActive} from './responder-location-data';

const messages = {
  UNAVAILABLE:'Rescue tracking is unavailable. Try again when connected.',
  FORBIDDEN:'This rescue task is unavailable to this account.',
  INACTIVE_REPORT:'This report is closed.',
  VERSION_CONFLICT:'This rescue task changed. Refresh before making another change.',
  INVALID_ASSIGNMENT:'Enter a valid team name and email, then confirm the responding team.',
  ACCOUNT_NOT_ELIGIBLE:'This account cannot be assigned. Check the verified account email.',
  INVALID_FIX:'Waiting for a fresh, valid location from this device.',
  SHARE_CHANGED:'Location sharing changed. Refresh the rescue task.',
  SHARE_ENDED:'The location sharing period ended.',
  INVALID_GRANT:'Share a new location, then allow the assigned team access if you choose.',
};
type Code = keyof typeof messages;
class TrackingError extends Error {
  constructor(readonly code: Code) {super(messages[code]);}
}
export function rescueErrorMessage(error:unknown) {
  return error instanceof TrackingError ? messages[error.code] : messages.UNAVAILABLE;
}
const counter = z.number().int().nonnegative();
const status = z.enum(['on_the_way','arrived']);
const instant = z.string().refine(value => Number.isFinite(Date.parse(value)));
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const teamName = z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f\u007f]+$/);
const point = z.object({sessionId:z.guid().nullable(),latitude,longitude,accuracy:z.number().nonnegative(),
  startedAt:instant,expiresAt:instant,capturedAt:instant,receivedAt:instant});
const tracking = z.object({
  reportId:z.guid(),active:z.boolean(),assignmentRevision:counter,controlVersion:counter,sessionVersion:counter,
  assignment:z.object({responderId:z.guid(),teamName,status,assignedAt:instant}).nullable(),
  teamPoint:point.nullable(),victimPoint:point.nullable(),
  destination:z.object({label:z.string(),latitude,longitude}).nullable(),
  victimAccess:z.object({allowed:z.boolean(),canAllow:z.boolean(),expiresAt:instant.nullable()}),
  permissions:z.object({canAssign:z.boolean(),canPublish:z.boolean(),canGrant:z.boolean()}),
});
const tasks = z.array(z.object({reportId:z.guid(),title:z.string(),teamName,status})).max(100);

async function rpc(name:string, args:Record<string,unknown>, signal?:AbortSignal):Promise<unknown> {
  let result;
  try {
    const request = createClient().rpc(name,args);
    result = await (signal ? request.abortSignal(signal) : request);
  } catch {throw new TrackingError('UNAVAILABLE');}
  if (result?.error) {
    if(result.status===401)throw new AuthenticationRequiredError();
    const code = result.error.message;
    throw new TrackingError(Object.hasOwn(messages,code) ? code as Code : 'UNAVAILABLE');
  }
  return result?.data;
}
async function rpcState(reportId:string,name:string,args:Record<string,unknown>,signal?:AbortSignal):Promise<RescueTrackingState> {
  const parsed=tracking.safeParse(await rpc(name,{p_report_id:reportId,...args},signal));
  if (!parsed.success || parsed.data.reportId!==reportId) throw new TrackingError('UNAVAILABLE');
  return parsed.data;
}

interface Seed {responderId?:string; teamName?:string; title?:string; active?:boolean; destination?:RescueTrackingState['destination']}
interface Demo {
  title:string;
  state:RescueTrackingState;
  grant:null|{id:string;version:number;end:number};
  cutoff:{victimVersion:number};
}
const demos=new Map<string,Demo>();
const iso = (time:number) => new Date(time).toISOString();
function demoRecord(reportId:string,options:Seed={}):Demo {
  let record=demos.get(reportId);
  if (!record) {
    const active=options.active??true;
    const assignment=active && options.responderId ? {responderId:options.responderId,teamName:options.teamName??'River rescue team',
      status:'on_the_way' as const,assignedAt:iso(Date.now())} : null;
    record={title:options.title??'Rescue assignment',grant:null,cutoff:{victimVersion:0},state:{reportId,active,
      assignmentRevision:assignment?1:0,controlVersion:0,sessionVersion:0,assignment,
      teamPoint:null,victimPoint:null,destination:options.destination??null,victimAccess:{allowed:false,canAllow:false,expiresAt:null},
      permissions:{canAssign:active,canPublish:Boolean(assignment),canGrant:Boolean(assignment)}}};
    demos.set(reportId,record);
    if (assignment || !active) setDemoResponderLocationActive(reportId,false,true);
  }
  const current=record.state;
  if (current.teamPoint && Date.parse(current.teamPoint.expiresAt)<=Date.now()) {
    current.teamPoint=null;
    current.sessionVersion++;
  }
  return record;
}
export function seedDemoRescueTracking(reportId:string,options:Seed={}):RescueTrackingState {
  return structuredClone(demoRecord(reportId,options).state);
}
export function setDemoRescueTrackingActive(reportId:string,active:boolean,reset=false) {
  const record=demoRecord(reportId);
  const state=record.state;
  const clear=reset || state.active && !active;
  state.active=active;
  state.permissions.canAssign=active;
  if (clear) {
    changeDemoAssignment(record,null);
    // Hide pre-closure receipts immediately, including while the version snapshot resolves.
    const cutoff={victimVersion:Infinity};
    record.cutoff=cutoff;
    void readLocation(reportId,true).then(victim=>{cutoff.victimVersion=victim.version;});
  } else {
    setDemoResponderLocationActive(reportId,active && !state.assignment);
  }
}
function editable(reportId:string,revision:number) {
  const record=demoRecord(reportId);
  if (!record.state.active) throw new TrackingError('INACTIVE_REPORT');
  if (record.state.assignmentRevision!==revision) throw new TrackingError('VERSION_CONFLICT');
  return record;
}
export async function readRescueTracking(reportId:string,demo:boolean):Promise<RescueTrackingState> {
  if (!demo) return rpcState(reportId,'read_rescue_tracking',{});
  const {marker,version}=await readLocation(reportId,true);
  const record=demoRecord(reportId);
  const state=structuredClone(record.state);
  if (!marker || marker.sessionId!==record.grant?.id || version!==record.grant.version) record.grant=null;
  const grant=record.grant && record.grant.end>Date.now()?record.grant:null;
  const canAllow=state.permissions.canGrant && Boolean(marker?.sessionId) && !record.grant
    && version>record.cutoff.victimVersion;
  state.victimAccess={allowed:!!grant,canAllow,expiresAt:grant?iso(grant.end):null};
  if (!state.active) state.destination=null;
  if (state.active && marker && version>record.cutoff.victimVersion)
    state.victimPoint={...marker,expiresAt:marker.expiresAt??iso(Date.now()+liveDuration)};
  return state;
}
export async function listRescueTasks(demo:boolean):Promise<RescueTask[]> {
  if (!demo) {
    const parsed=tasks.safeParse(await rpc('list_my_rescue_assignments',{}));
    if (!parsed.success) throw new TrackingError('UNAVAILABLE');
    return parsed.data;
  }
  return Array.from(demos.values()).flatMap(({state,title})=>state.active && state.assignment
    ? [{reportId:state.reportId,title,teamName:state.assignment.teamName,status:state.assignment.status}] : [])
    .sort((a,b)=>a.reportId.localeCompare(b.reportId)).slice(0,100);
}
function changeDemoAssignment(record:Demo,assignment:RescueTrackingState['assignment']) {
  const state=record.state;
  state.assignment=assignment;
  state.assignmentRevision++;
  state.sessionVersion++;
  state.controlVersion++;
  state.teamPoint=null;
  setDemoResponderLocationActive(state.reportId,state.active && !assignment,true);
  state.permissions.canPublish=Boolean(assignment);
  state.permissions.canGrant=Boolean(assignment);
  record.grant=null;
}
export async function assignRescue(reportId:string,demo:boolean,revision:number,email:string,name:string,confirmed:boolean) {
  if (!confirmed || !teamName.safeParse(name).success || !z.email().safeParse(email.trim()).success) throw new TrackingError('INVALID_ASSIGNMENT');
  if (!demo) return rpcState(reportId,'change_rescue_assignment',{p_assignment_revision:revision,p_action:'assign',
    p_email:email.trim(),p_team_name:name.trim(),p_confirmed:true});
  const record=editable(reportId,revision);
  changeDemoAssignment(record,{responderId:record.state.assignment?.responderId??'demo-responder',teamName:name.trim(),
    status:'on_the_way',assignedAt:iso(Date.now())});
  return readRescueTracking(reportId,true);
}
export async function revokeRescue(reportId:string,demo:boolean,revision:number) {
  if (!demo) return rpcState(reportId,'change_rescue_assignment',{p_assignment_revision:revision,p_action:'revoke'});
  changeDemoAssignment(editable(reportId,revision),null);
  return readRescueTracking(reportId,true);
}
export async function setRescueStatus(reportId:string,demo:boolean,revision:number,controlVersion:number,next:RescueStatus) {
  if (!demo) return rpcState(reportId,'change_rescue_status',{p_assignment_revision:revision,p_control_version:controlVersion,p_status:next});
  const {state}=editable(reportId,revision);
  if (state.controlVersion!==controlVersion || !state.assignment) throw new TrackingError('VERSION_CONFLICT');
  state.assignment.status=next;
  state.controlVersion++;
  return readRescueTracking(reportId,true);
}

type StopIntent = Pick<RescueConsent,'id'|'base'|'assignmentRevision'>;
function sessionArgs(c:StopIntent) {
  return {p_assignment_revision:c.assignmentRevision,p_session_id:c.id,p_base_version:c.base};
}
export async function writeRescueFix(reportId:string,demo:boolean,c:RescueConsent,fix:RescueFix,update:boolean,signal:AbortSignal) {
  const time=Date.now();
  if (!Number.isFinite(c.start) || c.start>time+5000 || time>=c.start+liveDuration) throw new TrackingError('SHARE_ENDED');
  if (!Number.isFinite(fix.timestamp) || fix.timestamp<time-60_000 || fix.timestamp>time+5000 ||
    !latitude.safeParse(fix.latitude).success || !longitude.safeParse(fix.longitude).success ||
    !Number.isFinite(fix.accuracy) || fix.accuracy<0) throw new TrackingError('INVALID_FIX');
  if (!demo) return rpcState(reportId,'change_rescue_location',{...sessionArgs(c),p_action:update?'update':'start',
    p_started_at:iso(c.start),p_captured_at:iso(fix.timestamp),p_latitude:fix.latitude,p_longitude:fix.longitude,p_accuracy:fix.accuracy},signal);
  if (signal.aborted) throw new TrackingError('UNAVAILABLE');
  const {state}=editable(reportId,c.assignmentRevision);
  if (!state.assignment) throw new TrackingError('FORBIDDEN');
  const previous=state.teamPoint;
  if (previous?.sessionId===c.id && state.sessionVersion===c.base+1) {
    if (!update) return readRescueTracking(reportId,true);
    if (Date.parse(previous.startedAt)!==c.start || Date.parse(previous.capturedAt)>=fix.timestamp) throw new TrackingError('INVALID_FIX');
  } else {
    if (update || previous || state.sessionVersion!==c.base) throw new TrackingError('SHARE_CHANGED');
    state.sessionVersion++;
  }
  state.teamPoint={sessionId:c.id,latitude:fix.latitude,longitude:fix.longitude,accuracy:fix.accuracy,
    startedAt:iso(c.start),expiresAt:iso(c.start+liveDuration),capturedAt:iso(fix.timestamp),receivedAt:iso(time)};
  return readRescueTracking(reportId,true);
}
export async function stopRescueLocation(reportId:string,demo:boolean,c:StopIntent) {
  if (!demo) return rpcState(reportId,'change_rescue_location',{...sessionArgs(c),p_action:'stop'});
  const {state}=editable(reportId,c.assignmentRevision);
  if (state.teamPoint?.sessionId===c.id && state.sessionVersion===c.base+1 || !state.teamPoint && state.sessionVersion===c.base) {
    state.teamPoint=null;
    state.sessionVersion++;
  }
  return readRescueTracking(reportId,true);
}
export async function setVictimAccess(reportId:string,demo:boolean,revision:number,allow:boolean,locationVersion?:number,sessionId?:string) {
  if (allow && (!Number.isSafeInteger(locationVersion) || !sessionId)) throw new TrackingError('INVALID_GRANT');
  if (!demo) return rpcState(reportId,'change_rescue_victim_access',{p_assignment_revision:revision,p_allow:allow,
    ...(allow?{p_location_version:locationVersion,p_session_id:sessionId}:{})});
  const victim=await readLocation(reportId,true);
  const record=allow?editable(reportId,revision):demoRecord(reportId);
  if (!allow) record.grant=victim.marker?.sessionId?{id:victim.marker.sessionId,version:victim.version,end:0}:null;
  else {
    if (!record.state.assignment || !victim.marker || victim.marker.sessionId!==sessionId || victim.version!==locationVersion ||
      victim.version<=record.cutoff.victimVersion)
      throw new TrackingError('INVALID_GRANT');
    if (record.grant?.id===sessionId && record.grant.version===victim.version) {
      if (record.grant.end<=Date.now()) throw new TrackingError('INVALID_GRANT');
    } else {
      record.grant={id:sessionId!,version:victim.version,end:Math.min(victim.marker.expiresAt?Date.parse(victim.marker.expiresAt):Infinity,Date.now()+liveDuration)};
    }
  }
  return readRescueTracking(reportId,true);
}
