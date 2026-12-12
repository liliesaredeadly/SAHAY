'use client';

import {createClient} from '../lib/supabase/browser';

export const responderLocationDuration = 30 * 60_000;
export interface ResponderLocationMarker {
  teamName: string;
  status: 'on_the_way' | 'arrived';
  latitude: number;
  longitude: number;
  updatedAt: string;
  expiresAt: string;
}
export interface ResponderLocationState {version: number; marker: ResponderLocationMarker | null}
export interface ResponderLocationInput {
  teamName: string;
  status: ResponderLocationMarker['status'];
  latitude: number;
  longitude: number;
  confirmed: boolean;
}
interface DemoState extends ResponderLocationState {active: boolean}
const demoStates = new Map<string, DemoState>();

function failure(code: string) {
  const messages: Record<string, string> = {
    PGRST202: 'Team location sharing needs database migration 013. Ask the workspace administrator to apply it.',
    VERSION_CONFLICT: 'This team location changed. Refresh it before updating.',
    FORBIDDEN: 'This team location is unavailable to this account.',
    INACTIVE_REPORT: 'This report is closed. Team locations can only be shared for active reports.',
    INVALID_RESPONSE_LOCATION: 'Confirm the responding team and enter a valid team name and position.',
  };
  return Object.assign(new Error(messages[code] ?? 'The team location is unavailable. Try again when connected.'), {code});
}

function validPoint(latitude: number, longitude: number) {
  return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}
function validTeam(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 80 && !/[\u0000-\u001f\u007f]/.test(name);
}
function validStatus(status: unknown): status is ResponderLocationMarker['status'] {
  return status === 'on_the_way' || status === 'arrived';
}
export function visibleResponderMarker(marker: ResponderLocationMarker | null, now: number) {
  return marker && Number.isFinite(Date.parse(marker.expiresAt)) && Date.parse(marker.expiresAt) > now ? marker : null;
}

function demoState(reportId: string) {
  let state = demoStates.get(reportId);
  if (!state) {state = {version:0,marker:null,active:true}; demoStates.set(reportId,state);}
  if (state.marker && !visibleResponderMarker(state.marker,Date.now())) {
    state.version++;
    state.marker = null;
  }
  return state;
}
function snapshot(state: ResponderLocationState): ResponderLocationState {
  return {version:state.version,marker:state.marker ? {...state.marker} : null};
}
export function setDemoResponderLocationActive(reportId: string, active: boolean, reset = false) {
  const state = demoState(reportId);
  if (reset || (state.active && !active)) {state.version++; state.marker=null;}
  state.active = active;
}

function parseState(value: unknown): ResponderLocationState {
  if (!value || typeof value !== 'object') throw failure('UNAVAILABLE');
  const state = value as ResponderLocationState;
  if (!Number.isSafeInteger(state.version) || state.version < 0 || state.marker === undefined) throw failure('UNAVAILABLE');
  const marker = state.marker;
  if (marker && (!validTeam(marker.teamName) || !validStatus(marker.status) || !validPoint(marker.latitude,marker.longitude)
    || !Number.isFinite(Date.parse(marker.updatedAt)) || !Number.isFinite(Date.parse(marker.expiresAt)))) throw failure('UNAVAILABLE');
  return {version:state.version,marker:visibleResponderMarker(marker,Date.now())};
}
async function rpc(name: string, args: Record<string, unknown>) {
  let result;
  try {result = await createClient().rpc(name,args);}
  catch {throw failure('UNAVAILABLE');}
  if (result.error) {
    const known = ['VERSION_CONFLICT','FORBIDDEN','INACTIVE_REPORT','INVALID_RESPONSE_LOCATION'];
    throw failure(result.error.code === 'PGRST202' ? 'PGRST202' : known.find(code => result.error.message === code) ?? 'UNAVAILABLE');
  }
  return parseState(result.data);
}

export async function readResponderLocation(reportId: string, demo: boolean): Promise<ResponderLocationState> {
  return demo ? snapshot(demoState(reportId)) : rpc('read_responder_location',{p_report_id:reportId});
}
export async function shareResponderLocation(reportId: string, demo: boolean, version: number, input: ResponderLocationInput): Promise<ResponderLocationState> {
  if (!Number.isSafeInteger(version) || version < 0 || !input.confirmed || !validTeam(input.teamName)
    || !validStatus(input.status) || !validPoint(input.latitude,input.longitude)) throw failure('INVALID_RESPONSE_LOCATION');
  if (!demo) return rpc('change_responder_location',{p_report_id:reportId,p_version:version,p_action:'share',
    p_team_name:input.teamName.trim(),p_status:input.status,p_latitude:input.latitude,p_longitude:input.longitude,p_confirmed:true});
  const state = demoState(reportId);
  if (!state.active) throw failure('INACTIVE_REPORT');
  if (state.version !== version) throw failure('VERSION_CONFLICT');
  const now = Date.now();
  state.version++;
  state.marker = {teamName:input.teamName.trim(),status:input.status,latitude:input.latitude,longitude:input.longitude,
    updatedAt:new Date(now).toISOString(),expiresAt:new Date(now+responderLocationDuration).toISOString()};
  return snapshot(state);
}
export async function stopResponderLocation(reportId: string, demo: boolean, version: number): Promise<ResponderLocationState> {
  if (!Number.isSafeInteger(version) || version < 0) throw failure('INVALID_RESPONSE_LOCATION');
  if (!demo) return rpc('change_responder_location',{p_report_id:reportId,p_version:version,p_action:'stop'});
  const state = demoState(reportId);
  if (state.version !== version) throw failure('VERSION_CONFLICT');
  state.version++;
  state.marker=null;
  return snapshot(state);
}
