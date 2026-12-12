// @vitest-environment jsdom
import {act,cleanup,renderHook} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useRescueGps,RescueLocationRevocations} from './use-rescue-gps';
import type {RescueConsent,RescueFix,RescueTrackingState} from '../types/rescue-tracking';
import * as tracking from '../components/rescue-tracking-data';

const {auth} = vi.hoisted(() => ({auth:{onAuthStateChange:vi.fn(),getSession:vi.fn(),getUser:vi.fn()}}));
vi.mock('../lib/supabase/browser', () => ({createClient: () => ({auth})}));
const start = Date.parse('2026-12-11T12:00:00Z');
let ownerId:string, reportId:string, state:RescueTrackingState;
let account:string|null;
const authListeners = new Set<(event:string,session:unknown)=>void>();
function switchTo(id:string|null) {
  account=id;
  for (const listener of authListeners) listener(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null);
}
const watches = new Map<number,{ok:PositionCallback; fail:PositionErrorCallback}>();
const clearWatch = vi.fn();
const onState = vi.fn();
const environment = (obj:object,key:string,value:unknown) => Object.defineProperty(obj,key,{configurable:true,value});
function fix(id:number,latitude:number) {
  watches.get(id)!.ok({coords:{latitude,longitude:10,accuracy:4},timestamp:Date.now()} as GeolocationPosition);
}
function accepted(c:RescueConsent,f:RescueFix):RescueTrackingState {
  return {...state,sessionVersion:c.base+1,teamPoint:{sessionId:c.id,latitude:f.latitude,longitude:f.longitude,accuracy:f.accuracy,
    startedAt:new Date(c.start).toISOString(),expiresAt:new Date(c.start+900000).toISOString(),
    capturedAt:new Date(f.timestamp).toISOString(),receivedAt:new Date().toISOString()}};
}
function setup(demo=false) {
  return renderHook(({snapshot}:{snapshot:RescueTrackingState|null}) => useRescueGps({reportId,ownerId,demo,state:snapshot,onState}),{initialProps:{snapshot:state as RescueTrackingState|null}});
}
beforeEach(() => {
  ownerId=crypto.randomUUID(); reportId=crypto.randomUUID(); account=ownerId;
  state={reportId,active:true,assignmentRevision:4,controlVersion:3,sessionVersion:6,
    assignment:{responderId:ownerId,teamName:'River rescue',status:'on_the_way',assignedAt:new Date(start).toISOString()},
    permissions:{canPublish:true,canAssign:false,canGrant:false},teamPoint:null,victimPoint:null,destination:null,victimAccess:{allowed:false,canAllow:false,expiresAt:null}};
  watches.clear(); authListeners.clear(); vi.clearAllMocks(); localStorage.clear();
  vi.useFakeTimers(); vi.setSystemTime(start);
  environment(document,'hidden',false); environment(navigator,'onLine',true);
  environment(navigator,'geolocation',{clearWatch,watchPosition:(ok:PositionCallback,fail:PositionErrorCallback) => {
    const id=watches.size+1; watches.set(id,{ok,fail}); return id;
  }});
  auth.onAuthStateChange.mockImplementation(listener => {
    authListeners.add(listener);
    listener('INITIAL_SESSION',account?{user:{id:account}}:null);
    return {data:{subscription:{unsubscribe:() => authListeners.delete(listener)}}};
  });
  auth.getSession.mockImplementation(async () => ({data:{session:account?{user:{id:account}}:null}}));
  auth.getUser.mockImplementation(async () => ({data:{user:account?{id:account}:null},error:null}));
  vi.spyOn(tracking,'stopRescueLocation').mockResolvedValue({...state,sessionVersion:7});
});
afterEach(() => {cleanup(); vi.restoreAllMocks(); vi.useRealTimers();});
it('requests GPS only on Start, throttles to five seconds, and selects only the latest pending fix', async () => {
  const write = vi.spyOn(tracking,'writeRescueFix').mockImplementation(async (_r,_d,c,f) => accepted(c,f));
  const {result} = setup();
  expect(watches.size).toBe(0);
  act(() => result.current.start());
  await act(async () => fix(1,1));
  await act(async () => {vi.advanceTimersByTime(1000);fix(1,2);vi.advanceTimersByTime(1000);fix(1,3);});
  expect(write).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTime(3000));
  expect(write.mock.calls.map(call=>[call[3].latitude,call[4]])).toEqual([[1,false],[3,true]]);
});
it('aborts a hidden upload, discards hidden callbacks, and resumes only a fresh sample within the original consent', async () => {
  let acknowledge!:() => void;
  const write = vi.spyOn(tracking,'writeRescueFix').mockImplementation((_r,_d,c,f) => new Promise(resolve=>{acknowledge=()=>resolve(accepted(c,f));}));
  const {result} = setup();
  act(() => {result.current.start();fix(1,2);});
  act(() => {environment(document,'hidden',true);document.dispatchEvent(new Event('visibilitychange'));});
  expect(write.mock.calls[0][5].aborted).toBe(true);
  expect(result.current.phase).toBe('paused');
  await act(async () => {fix(1,3);acknowledge();});
  expect(onState).not.toHaveBeenCalled();
  act(() => {vi.advanceTimersByTime(6000);environment(document,'hidden',false);document.dispatchEvent(new Event('visibilitychange'));});
  await act(async () => {fix(1,4);fix(2,5);acknowledge();});
  expect(write.mock.calls.map(call=>call[3].latitude)).toEqual([2,5]);
  await act(async () => vi.advanceTimersByTime(894_000));
  expect(result.current.consent).toBeNull();
  expect(clearWatch).toHaveBeenCalledWith(2);
  act(() => fix(2,6));
  expect(write).toHaveBeenCalledTimes(2);
});
it.each(['reassignment','auth switch','pending signout','pagehide','unmount'])('ignores a late acknowledgement after %s', async reason => {
  let acknowledge!:() => void;
  const write = vi.spyOn(tracking,'writeRescueFix').mockImplementation((_r,_d,c,f) => new Promise(resolve=>{acknowledge=()=>resolve(accepted(c,f));}));
  const panel = setup();
  act(() => {panel.result.current.start();fix(1,2);});
  act(() => {
    if (reason==='reassignment') panel.rerender({snapshot:{...state,assignmentRevision:5}});
    if (reason==='auth switch') switchTo(crypto.randomUUID());
    if (reason==='pending signout') window.dispatchEvent(new Event('sahay-before-signout'));
    if (reason==='pagehide') window.dispatchEvent(new Event('pagehide'));
    if (reason==='unmount') panel.unmount();
  });
  await act(async () => {fix(1,3);acknowledge();});
  expect(write.mock.calls[0][5].aborted).toBe(true);
  expect(write).toHaveBeenCalledTimes(1);
  expect(onState.mock.calls.some(([snapshot])=>snapshot.teamPoint)).toBe(false);
});
it('records only identifiers when stopped offline before first ACK, and retries only as the same owner', async () => {
  const write = vi.spyOn(tracking,'writeRescueFix').mockImplementation(() => new Promise(()=>{}));
  const panel=setup(); act(() => {panel.result.current.start();fix(1,22.5967);});
  const id=panel.result.current.consent!.id;
  act(() => {environment(navigator,'onLine',false);window.dispatchEvent(new Event('offline'));});
  expect(clearWatch).toHaveBeenCalledWith(1);
  act(() => panel.result.current.stop());
  expect(panel.result.current.pendingStop).toBe(true);
  expect(panel.result.current.message).toMatch(/connect/i);
  expect(write.mock.calls[0][5].aborted).toBe(true);
  const stored=JSON.stringify(localStorage);
  expect(stored).toContain(id);
  expect(stored).not.toMatch(/latitude|longitude|accuracy|22\.5967|2026-12-11T12/);
  panel.unmount();
  act(()=>{switchTo(crypto.randomUUID());environment(navigator,'onLine',true);});
  renderHook(()=>RescueLocationRevocations({ownerId,demo:false}));
  await act(async()=>window.dispatchEvent(new Event('online')));
  expect(tracking.stopRescueLocation).not.toHaveBeenCalled();
  await act(async()=>{switchTo(ownerId);window.dispatchEvent(new Event('online'));});
  expect(tracking.stopRescueLocation).toHaveBeenCalledWith(reportId,false,expect.objectContaining({id,base:6,assignmentRevision:4}));
  expect(JSON.stringify(localStorage)).not.toContain(id);
});
it('retains Stop on a known server session after a failed read without enabling silent collection', async () => {
  const c={id:crypto.randomUUID(),base:6,assignmentRevision:4,start};
  state=accepted(c,{latitude:12,longitude:34,accuracy:5,timestamp:start});
  const panel=setup();
  panel.rerender({snapshot:null});
  expect(watches.size).toBe(0);
  await act(async()=>panel.result.current.stop());
  expect(tracking.stopRescueLocation).toHaveBeenCalledWith(reportId,false,expect.objectContaining({id:c.id,base:6}));
});
it.each([
  ['FORBIDDEN',true],['VERSION_CONFLICT',true],['INACTIVE_REPORT',true],['SHARE_ENDED',true],['UNAVAILABLE',false],
] as const)('handles %s on reconnect after the original task has unmounted',async(code,retired)=>{
  const panel=setup();
  act(()=>{panel.result.current.start();environment(navigator,'onLine',false);window.dispatchEvent(new Event('offline'));});
  const id=panel.result.current.consent!.id;
  act(()=>panel.result.current.stop());
  panel.unmount();
  vi.mocked(tracking.stopRescueLocation).mockRejectedValue(Object.assign(new Error('Stop failed'),{code}));
  renderHook(()=>RescueLocationRevocations({ownerId,demo:false}));
  await act(async()=>{environment(navigator,'onLine',true);window.dispatchEvent(new Event('online'));});
  expect(tracking.stopRescueLocation).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(localStorage).includes(id)).toBe(!retired);
  await act(async()=>vi.advanceTimersByTimeAsync(15_000));
  expect(tracking.stopRescueLocation).toHaveBeenCalledTimes(retired?1:2);
});
it('retains a queued Stop if the owner cannot be confirmed after a terminal response',async()=>{
  const panel=setup();
  act(()=>{panel.result.current.start();environment(navigator,'onLine',false);window.dispatchEvent(new Event('offline'));});
  const id=panel.result.current.consent!.id;
  act(()=>panel.result.current.stop());
  panel.unmount();
  vi.mocked(tracking.stopRescueLocation).mockImplementation(async()=>{
    switchTo(crypto.randomUUID());
    throw Object.assign(new Error('Stop failed'),{code:'FORBIDDEN'});
  });
  renderHook(()=>RescueLocationRevocations({ownerId,demo:false}));
  await act(async()=>{environment(navigator,'onLine',true);window.dispatchEvent(new Event('online'));});
  expect(tracking.stopRescueLocation).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(localStorage)).toContain(id);
});
it('keeps Start disabled across a token refresh while sign-out is in progress',()=>{
  const panel=setup();
  act(()=>{
    window.dispatchEvent(new Event('sahay-before-signout'));
    for (const listener of authListeners) listener('TOKEN_REFRESHED',{user:{id:ownerId}});
    panel.result.current.start();
  });
  expect(watches.size).toBe(0);
  expect(panel.result.current.consent).toBeNull();
});
it('releases an offline cancellation once the server confirms a newer assignment, so it cannot block a later task',async()=>{
  const panel=setup();
  act(()=>{panel.result.current.start();environment(navigator,'onLine',false);window.dispatchEvent(new Event('offline'));});
  act(()=>panel.result.current.stop());
  expect(panel.result.current.pendingStop).toBe(true);
  act(()=>{environment(navigator,'onLine',true);panel.rerender({snapshot:{...state,assignmentRevision:7,sessionVersion:10}});});
  expect(panel.result.current.pendingStop).toBe(false);
  expect(localStorage.length).toBe(0);
  act(()=>panel.result.current.start());
  expect(watches.size).toBe(2);
});
it('does not rewind a newer polled GPS point when an earlier upload acknowledgement arrives',async()=>{
  let acknowledge!:()=>void;
  const write=vi.spyOn(tracking,'writeRescueFix').mockImplementation((_r,_d,c,f)=>new Promise(resolve=>{acknowledge=()=>resolve(accepted(c,f));}));
  const panel=setup();
  act(()=>{panel.result.current.start();fix(1,1);});
  const c=write.mock.calls[0][2];
  const next=accepted(c,{latitude:2,longitude:10,accuracy:4,timestamp:start+1000});
  panel.rerender({snapshot:next});
  await act(async()=>acknowledge());
  expect(onState.mock.calls.some(([snapshot])=>snapshot.teamPoint?.latitude===1)).toBe(false);
});
it('ends collection on permission denial and never requests device GPS for a demo', async () => {
  const panel=setup();
  act(()=>panel.result.current.start());
  await act(async()=>watches.get(1)!.fail({code:1,message:'private details'} as GeolocationPositionError));
  expect(panel.result.current.phase).toBe('error');
  expect(panel.result.current.message).toMatch(/permission/i);
  expect(panel.result.current.consent).toBeNull();
  panel.unmount(); watches.clear();
  const write=vi.spyOn(tracking,'writeRescueFix').mockImplementation(async (_r,_d,c,f)=>accepted(c,f));
  const demo=setup(true);
  await act(async()=>demo.result.current.start());
  expect(watches.size).toBe(0);
  expect(write.mock.calls[0][1]).toBe(true);
  expect(demo.result.current.message).toMatch(/synthetic|fictional/i);
});
