'use client';

import {createClient} from '../lib/supabase/browser';

export const liveDuration = 15 * 60_000;
export type ShareMode = 'once' | 'live';
export interface Marker {
  sessionId: string | null;
  mode: ShareMode;
  startedAt: string;
  expiresAt: string | null;
  capturedAt: string;
  receivedAt: string;
  latitude: number;
  longitude: number;
  accuracy: number;
}
export interface ShareState {version: number; marker: Marker | null}
export interface Consent {id: string; base: number; mode: ShareMode; start: number}
export interface Fix {latitude: number; longitude: number; accuracy: number; timestamp: number}
export interface StopIntent {id: string; base: number}
export interface RemovalHandle extends StopIntent {mode: ShareMode; expiresAt: string | null}
const demoStates = new Map<string, ShareState>();
const empty: ShareState = {version: 0, marker: null};

export function visibleMarker(marker: Marker | null, now: number) {
  return marker && (!marker.expiresAt || Date.parse(marker.expiresAt) > now) ? marker : null;
}
export function ageOf(instant: string, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(instant)) / 1000));
  if (seconds < 60) return seconds + 's ago';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' min ago';
  if (seconds < 86400) return Math.floor(seconds / 3600) + ' h ago';
  return Math.floor(seconds / 86400) + ' d ago';
}
export function countdown(end: number, now: number) {
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
export {mapsUrl} from '../domains/locations/places';
export const reportLocationAcknowledged='sahay-report-location-acknowledged';
function acknowledgeLocation(reportId:string){
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(reportLocationAcknowledged,{detail:{reportId}}));
}

async function rpc(name: string, args: Record<string, unknown>, signal?:AbortSignal): Promise<ShareState> {
  const request = createClient().rpc(name, args);
  const {data, error} = await (signal ? request.abortSignal(signal) : request);
  if (error) throw new Error(error.message);
  return data;
}
export async function readLocation(reportId: string, demo: boolean, signal?:AbortSignal): Promise<ShareState> {
  signal?.throwIfAborted();
  if (!demo) return rpc('read_report_location', {p_report_id: reportId},signal);
  const state = demoStates.get(reportId) ?? empty;
  return {...state, marker: visibleMarker(state.marker, Date.now())};
}
export async function writeFix(reportId: string, demo: boolean, consent: Consent, fix: Fix, update: boolean, signal: AbortSignal) {
  if (!demo) {const result=await rpc('change_report_location', {
    p_report_id: reportId, p_session_id: consent.id, p_base_version: consent.base,
    p_action: update ? 'update' : consent.mode,
    p_started_at: new Date(consent.start).toISOString(), p_captured_at: new Date(fix.timestamp).toISOString(),
    p_latitude: fix.latitude, p_longitude: fix.longitude, p_accuracy: fix.accuracy,
  }, signal);if(!signal.aborted)acknowledgeLocation(reportId);return result;}
  const previous = await readLocation(reportId, true);
  if (update ? previous.marker?.sessionId !== consent.id : previous.version !== consent.base) throw Error('SHARE_CHANGED');
  const value: ShareState = {version: consent.base + 1, marker: {
    mode: consent.mode, sessionId: consent.id, startedAt: new Date(consent.start).toISOString(),
    expiresAt: consent.mode === 'live' ? new Date(consent.start + liveDuration).toISOString() : null,
    capturedAt: new Date(fix.timestamp).toISOString(), receivedAt: new Date().toISOString(),
    latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy,
  }};
  demoStates.set(reportId, value);
  if(!signal.aborted)acknowledgeLocation(reportId);
  return value;
}
export async function stopLocation(reportId: string, demo: boolean, intent: StopIntent) {
  if (!demo) {const result=await rpc('change_report_location', {
    p_report_id: reportId, p_session_id: intent.id, p_base_version: intent.base, p_action: 'stop',
  });acknowledgeLocation(reportId);return result;}
  const state = await readLocation(reportId, true);
  if (state.marker?.sessionId === intent.id || (!state.marker && state.version === intent.base)) {
    demoStates.set(reportId, {version: state.version + 1, marker: null});
  }
  const result=await readLocation(reportId, true);acknowledgeLocation(reportId);return result;
}

// Persist only cancellation identifiers. A fresh fix must always come from an active consent.
const memoryIntents = new Map<string, StopIntent>();
function stopPrefix(ownerId: string, reportId: string) {return 'sahay.location.stop.' + ownerId + '.' + reportId + '.';}
function removalKey(ownerId: string, reportId: string) {return 'sahay.location.remove.' + ownerId + '.' + reportId;}
export function saveRemovalHandle(ownerId: string, reportId: string, state: ShareState) {
  const point = state.marker;
  const handle: RemovalHandle | null = point?.sessionId ? {
    id: point.sessionId, base: state.version-1, mode: point.mode, expiresAt:point.expiresAt,
  } : null;
  try {
    if (handle) localStorage.setItem(removalKey(ownerId,reportId), JSON.stringify(handle));
    else localStorage.removeItem(removalKey(ownerId,reportId));
  } catch { /* The mounted receipt also retains a removal handle. */ }
  return handle;
}
export function readRemovalHandle(ownerId: string, reportId: string): RemovalHandle | null {
  try {
    const handle = JSON.parse(localStorage.getItem(removalKey(ownerId,reportId)) ?? 'null');
    if (handle && typeof handle.id === 'string' && Number.isSafeInteger(handle.base)
      && (handle.mode==='once' || handle.mode==='live' && Date.parse(handle.expiresAt)>Date.now())) return handle;
  } catch { /* No persistent handle is available. */ }
  return null;
}
export function rememberStop(ownerId: string, reportId: string, intent: StopIntent) {
  const key = stopPrefix(ownerId, reportId) + intent.id;
  memoryIntents.set(key, intent);
  try {localStorage.setItem(key, String(intent.base));} catch { /* Retry in this tab. */ }
  try {
    if (readRemovalHandle(ownerId,reportId)?.id === intent.id) localStorage.removeItem(removalKey(ownerId,reportId));
  } catch { /* The pending cancellation already identifies the session. */ }
}
export function forgetStop(ownerId: string, reportId: string, intent: StopIntent) {
  const key = stopPrefix(ownerId, reportId) + intent.id;
  memoryIntents.delete(key);
  try {localStorage.removeItem(key);} catch { /* Storage unavailable. */ }
}
export function pendingStops(ownerId: string, reportId: string) {
  const prefix = stopPrefix(ownerId, reportId);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) {
        const base = Number(localStorage.getItem(key));
        if (Number.isSafeInteger(base) && base >= 0) memoryIntents.set(key, {id: key.slice(prefix.length), base});
      }
    }
  } catch { /* Memory intents are still usable. */ }
  return Array.from(memoryIntents).filter(([key]) => key.startsWith(prefix)).map(([,intent]) => intent);
}

const flushing = new Map<string, Promise<void>>();
export function retryStops(ownerId: string) {
  const existing = flushing.get(ownerId);
  if (existing) return existing;
  const prefix = 'sahay.location.stop.' + ownerId + '.';
  const work = async () => {
    const matchesOwner = async () => {
      try {return (await createClient().auth.getSession()).data.session?.user.id===ownerId;}
      catch {return false;}
    };
    if (!await matchesOwner()) return;
    const reports = new Set<string>();
    const collect = (key: string | null) => {
      if (key?.startsWith(prefix)) reports.add(key.slice(prefix.length).split('.')[0]);
    };
    for (const key of memoryIntents.keys()) collect(key);
    try {for (let i=0; i<localStorage.length; i++) collect(localStorage.key(i));} catch { /* In-memory only. */ }
    for (const reportId of reports) {
      for (const intent of pendingStops(ownerId, reportId)) {
        try {
          if (!await matchesOwner()) return;
          await stopLocation(reportId, false, intent);
          forgetStop(ownerId, reportId, intent);
          window.dispatchEvent(new CustomEvent('sahay-location-revoked', {detail: {reportId, id: intent.id}}));
        } catch { /* Keep the cancellation for reconnect. */ }
      }
    }
  };
  const result = work().finally(() => flushing.delete(ownerId));
  flushing.set(ownerId, result);
  return result;
}
