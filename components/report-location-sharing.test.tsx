// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {ReportLocationRevocations, ReportLocationSharing} from './report-location-sharing';
import {ReportLocationReview} from './report-location-review';
import {IncidentDetail} from './incident-detail';
import {demoIncidents, demoProfile} from '../lib/demo';
import type {ShareState} from './report-location-data';

const {rpc,authListeners,getUser} = vi.hoisted(() => ({rpc:vi.fn(),getUser:vi.fn(),authListeners:new Set<(event:string,session:any)=>void>()}));
vi.mock('../lib/supabase/browser', () => ({createClient:() => ({
  auth:{getUser,getSession:async()=>({data:{session:{user:{id:'reporter-one'}}}}),onAuthStateChange:(callback:(event:string,session:any)=>void)=>{
    authListeners.add(callback); callback('INITIAL_SESSION',{user:{id:'reporter-one'}});
    return {data:{subscription:{unsubscribe:()=>authListeners.delete(callback)}}};
  }},
  rpc:(...args:unknown[]) => {
    const result=rpc(...args);
    return Object.assign(result,{abortSignal:()=>result});
  },
})}));
let reportId:string;
const ownerId='reporter-one';
let current:ShareState;
let onPosition:PositionCallback;
const clearWatch=vi.fn();
const watchPosition=vi.fn((success:PositionCallback) => {onPosition=success; return 3;});
function connected(value:boolean) {
  Object.defineProperty(navigator,'onLine',{configurable:true,value});
  window.dispatchEvent(new Event(value?'online':'offline'));
}
function deliverFix() {
  onPosition({timestamp:Date.now(),coords:{latitude:21.05,longitude:88.88,accuracy:10}} as GeolocationPosition);
}
function api(name:string, args:Record<string,any>) {
  if (name==='change_report_location') {
    if (args.p_action==='stop') current={version:current.version+1,marker:null};
    else current={version:1,marker:{mode:args.p_action,sessionId:args.p_session_id,latitude:args.p_latitude,
      longitude:args.p_longitude,accuracy:args.p_accuracy,startedAt:args.p_started_at,capturedAt:args.p_captured_at,
      receivedAt:new Date().toISOString(),expiresAt:args.p_action==='live'?new Date(Date.now()+900000).toISOString():null}};
  }
  return {data:current,error:null};
}
async function open(demo=false) {
  render(<><ReportLocationRevocations {...{ownerId,demo}}/><ReportLocationSharing {...{ownerId,reportId,demo}}/></>);
  fireEvent.click(screen.getByRole('button',{name:'Private reporter location'}));
  await screen.findByRole('button',{name:'Share live for 15 minutes'});
}
beforeEach(() => {
  current={version:0,marker:null}; reportId=crypto.randomUUID();
  localStorage.clear(); vi.clearAllMocks(); connected(true);
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{clearWatch,watchPosition}});
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
  rpc.mockImplementation(async (name,args) => api(name,args));
  getUser.mockResolvedValue({data:{user:{id:ownerId}},error:null});
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();cleanup();});

it('throttles live upload attempts even before the first successful acknowledgement',async()=>{
  await open();
  fireEvent.click(screen.getByRole('button',{name:'Share live for 15 minutes'}));
  rpc.mockImplementation(async(name,args)=>name==='change_report_location'&&args.p_action!=='stop'
    ? {data:null,error:{message:'Offline transport'}} : api(name,args));
  let instant=Date.now();
  vi.spyOn(Date,'now').mockImplementation(()=>instant);
  for(let i=0;i<4;i++){await act(async()=>deliverFix());instant+=1000;}
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='live')).toHaveLength(1);
  instant+=1000;
  await act(async()=>deliverFix());
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='live')).toHaveLength(2);
});

it('does not read GPS for collapsed receipts when the auth session initializes',async()=>{
  render(<ReportLocationSharing {...{ownerId,reportId}} demo={false}/>);
  await act(async()=>{});
  expect(rpc).not.toHaveBeenCalled();
});

it('expires an existing live-share status while its receipt is collapsed without collecting or revoking location',async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-13T12:00:00Z'));
  const instant=Date.now();
  current={version:1,marker:{sessionId:crypto.randomUUID(),mode:'live',
    startedAt:new Date(instant-899750).toISOString(),expiresAt:new Date(instant+250).toISOString(),
    capturedAt:new Date(instant).toISOString(),receivedAt:new Date(instant).toISOString(),
    latitude:21.05,longitude:88.88,accuracy:10}};
  render(<ReportLocationSharing {...{ownerId,reportId}} demo={false}/>);
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Private reporter location'})));
  expect(screen.getByText('Live location shared')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Private reporter location'}));
  expect(screen.getByRole('button',{name:'Private reporter location · Live location shared'})).toBeVisible();
  const requests=rpc.mock.calls.length;

  await act(async()=>vi.advanceTimersByTimeAsync(250));

  expect(screen.getByRole('button',{name:'Private reporter location'})).toBeVisible();
  expect(screen.queryByRole('button',{name:/Live location shared/})).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(requests);
  expect(watchPosition).not.toHaveBeenCalled();
  expect(rpc.mock.calls.some(([,args])=>args.p_action==='stop')).toBe(false);
});

it('keeps an accepted one-time share when its acknowledgement arrives while hidden',async()=>{
  await open();
  fireEvent.click(screen.getByRole('button',{name:'Share my location once'}));
  let acknowledge!:()=>void;
  rpc.mockImplementationOnce((name,args)=>new Promise(resolve=>{acknowledge=()=>resolve(api(name,args));}));
  act(deliverFix);
  act(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));});
  await act(async()=>acknowledge());
  act(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});
  await screen.findByText('One-time location shared');
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='stop'||args.p_action==='update')).toHaveLength(0);
});

it('does not render a live acknowledgement from before a hidden-to-visible transition',async()=>{
  await open();
  fireEvent.click(screen.getByRole('button',{name:'Share live for 15 minutes'}));
  let acknowledge!:()=>void;
  rpc.mockImplementationOnce((name,args)=>new Promise(resolve=>{acknowledge=()=>resolve(api(name,args));}));
  act(deliverFix);
  act(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));
  });
  await act(async()=>acknowledge());
  expect(screen.queryByText('Live location shared')).toBeNull();
});

it('disables sharing immediately while signout is still pending',async()=>{
  await open();
  act(()=>window.dispatchEvent(new Event('sahay-before-signout')));
  expect(screen.queryByRole('button',{name:'Share live for 15 minutes'})).toBeNull();
  expect(screen.getByText(/Sign in with this report's account/i)).toBeVisible();
});

it('keeps sharing blocked during signout token events until the shell mounts it again',async()=>{
  await open();
  act(()=>window.dispatchEvent(new Event('sahay-before-signout')));
  await act(async()=>{for(const listener of authListeners)listener('TOKEN_REFRESHED',{user:{id:ownerId}});});
  expect(screen.queryByRole('button',{name:'Share live for 15 minutes'})).toBeNull();
  expect(getUser).not.toHaveBeenCalled();
  cleanup();
  await open();
  expect(await screen.findByRole('button',{name:'Share live for 15 minutes'})).toBeVisible();
});

it('pauses victim GPS in a hidden page and ignores a callback already queued before the pause', async () => {
  await open();
  fireEvent.click(screen.getByRole('button',{name:'Share live for 15 minutes'}));
  await act(async()=>deliverFix());
  const uploads=rpc.mock.calls.filter(([,args])=>args.p_action==='live'||args.p_action==='update').length;
  act(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(clearWatch).toHaveBeenCalledWith(3);
  await act(async()=>deliverFix());
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='live'||args.p_action==='update')).toHaveLength(uploads);
  expect(screen.getByText(/Sharing paused.*keep this page open/i)).toBeVisible();
});

it('releases victim GPS and clears its location when the signed-in account changes', async () => {
  await open();
  fireEvent.click(screen.getByRole('button',{name:'Share live for 15 minutes'}));
  await act(async()=>deliverFix());
  const uploads=rpc.mock.calls.filter(([,args])=>args.p_action==='live'||args.p_action==='update').length;
  act(()=>{for(const listener of authListeners)listener('SIGNED_IN',{user:{id:'another-account'}});});
  expect(clearWatch).toHaveBeenCalledWith(3);
  await act(async()=>deliverFix());
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='live'||args.p_action==='update')).toHaveLength(uploads);
  expect(screen.queryByText('Live location shared')).toBeNull();
  expect(screen.getByText(/Sign in with this report's account/i)).toBeVisible();
});

it('requests GPS only on opt-in and marks the receipt shared only after the server accepts the fix', async () => {
  await open(); expect(watchPosition).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Share live for 15 minutes'}));
  expect(watchPosition).toHaveBeenCalledOnce();
  let ack!:() => void;
  rpc.mockImplementationOnce((name,args) => new Promise(resolve => {ack=() => resolve(api(name,args));}));
  act(deliverFix);
  expect(screen.queryByText('Live location shared')).toBeNull();
  await act(async () => ack());
  expect(screen.getByText('Live location shared')).toBeVisible();
  expect(screen.getByText(/Accuracy ±10 m/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Stop sharing'}));
  await screen.findByRole('button',{name:'Share live for 15 minutes'});
  expect(clearWatch).toHaveBeenCalledWith(3);
  const calls=rpc.mock.calls.length;
  act(deliverFix);
  expect(rpc.mock.calls.length).toBe(calls);
});
it('queues only a revocation while offline, retries on reconnect and ignores late samples', async () => {
  await open();
  fireEvent.click(screen.getByRole('button',{name:'Share live for 15 minutes'}));
  await act(async () => deliverFix());
  act(() => connected(false));
  fireEvent.click(screen.getByRole('button',{name:'Stop sharing'}));
  expect(screen.getByText(/waiting for the server to confirm removal/i)).toBeVisible();
  expect(JSON.stringify(localStorage)).not.toMatch(/21\.05|88\.88|latitude|longitude/);
  expect(localStorage.length).toBe(1);
  act(deliverFix);
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='stop')).toHaveLength(0);
  act(() => connected(true));
  await waitFor(() => expect(localStorage.length).toBe(0));
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='stop')).toHaveLength(1);
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='update')).toHaveLength(0);
});
it('uses a single synthetic point across receipt and private review without contacting GPS or Supabase',async () => {
  await open(true);
  fireEvent.click(screen.getByRole('button',{name:'Share my location once'}));
  await screen.findByText('One-time location shared');
  cleanup();
  render(<ReportLocationReview reportId={reportId} demo/>);
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Private reporter location'}));
  const link=await screen.findByRole('link',{name:/Open reporter position in Google Maps/});
  expect(link).toHaveAttribute('href',expect.stringContaining('22.5903%2C88.3704'));
  expect(rpc).not.toHaveBeenCalled();
  expect(watchPosition).not.toHaveBeenCalled();
});
it('can revoke an acknowledged one-time position after reopening its receipt offline', async () => {
  await open();
  fireEvent.click(screen.getByRole('button',{name:'Share my location once'}));
  await act(async () => deliverFix());
  expect(screen.getByText('One-time location shared')).toBeVisible();
  expect(JSON.stringify(localStorage)).not.toMatch(/21\.05|88\.88|latitude|longitude/);
  cleanup();
  connected(false);
  render(<><ReportLocationRevocations ownerId={ownerId} demo={false}/><ReportLocationSharing {...{reportId,ownerId}} demo={false}/></>);
  fireEvent.click(screen.getByRole('button',{name:'Private reporter location'}));
  fireEvent.click(await screen.findByRole('button',{name:'Remove shared location'}));
  expect(screen.getByText(/waiting for the server to confirm removal/i)).toBeVisible();
  act(() => connected(true));
  await waitFor(() => expect(current.marker).toBeNull());
  await waitFor(() => expect(localStorage.length).toBe(0));
});
it('retries a one-time delivery using the same observed point and timestamp',async () => {
  await open();
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button',{name:'Share my location once'}));
  rpc.mockImplementationOnce(async () => ({data:null,error:{message:'Network unavailable'}}));
  await act(async () => deliverFix());
  expect(screen.getByText(/Retrying the same point/)).toBeVisible();
  // A device callback already posted before clearWatch may still be delivered.
  await act(async () => onPosition({timestamp:Date.now()+1000,coords:{latitude:22.5,longitude:80.5,accuracy:8}} as GeolocationPosition));
  expect(rpc.mock.calls.filter(([,args])=>args.p_action==='once')).toHaveLength(1);
  await act(async()=>vi.advanceTimersByTimeAsync(15_000));
  const uploads=rpc.mock.calls.filter(([,args])=>args.p_action==='once');
  expect(uploads).toHaveLength(2);
  expect(uploads[1][1]).toEqual(uploads[0][1]);
  expect(screen.getByText('One-time location shared')).toBeVisible();
});
it('keeps the verified incident map separate and closes the private reviewer view to field viewers', () => {
  const incident = {...demoIncidents[0], locationVerified:true, latitude:20.5, longitude:85.5};
  const props = {incident, profile:demoProfile, onAction:vi.fn(), onNeed:vi.fn(), demo:true};
  const {rerender} = render(<IncidentDetail {...props}/>);
  expect(screen.getByRole('link',{name:/verified incident location in Google Maps/i}))
    .toHaveAttribute('href',expect.stringContaining('20.5%2C85.5'));
  expect(screen.getByRole('button',{name:'Private reporter location'})).toBeVisible();
  rerender(<IncidentDetail {...props} profile={{...demoProfile,role:'field_viewer'}}/>);
  expect(screen.queryByRole('button',{name:'Private reporter location'})).toBeNull();
  rerender(<IncidentDetail {...props} incident={{...incident,locationVerified:false}}/>);
  expect(screen.queryByRole('link',{name:/verified incident location in Google Maps/i})).toBeNull();
});
