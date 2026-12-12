// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {RescueTrackingState} from '../types/rescue-tracking';
import {RescueAssignmentEditor, RescueTasks, RescueTrackingPanel} from './rescue-tracking';
import {AccountAccessContext} from './account-access';

const api = vi.hoisted(() => ({
  readRescueTracking: vi.fn(), listRescueTasks: vi.fn(), setVictimAccess: vi.fn(),
  assignRescue: vi.fn(), revokeRescue: vi.fn(), setRescueStatus: vi.fn(),
  rescueErrorMessage: () => 'Please refresh and try again.',
}));
const {readLocation, mapLoaded, subscribe, getUser,gpsOptions} = vi.hoisted(() => ({readLocation: vi.fn(), mapLoaded: vi.fn(), subscribe: vi.fn(),getUser:vi.fn(),gpsOptions:{onState:null as null|(()=>void)}}));
vi.mock('./rescue-tracking-data', () => api);
vi.mock('../lib/supabase/browser', () => ({createClient: () => ({auth: {onAuthStateChange: subscribe,getUser}})}));
vi.mock('./report-location-data', async importOriginal => ({...await importOriginal<object>(), readLocation}));
vi.mock('../hooks/use-rescue-gps', () => ({
  useRescueGps: (options:{onState:()=>void}) => {gpsOptions.onState=options.onState;return {start: vi.fn(), stop: vi.fn(), phase: 'idle', message: '', consent: null, now: Date.now(), pendingStop: false};},
}));
vi.mock('./rescue-tracking-map', () => ({default: (props: unknown) => {mapLoaded(props); return <div>Private map surface</div>;}}));

const props = {ownerId: 'owner', reportId: 'receipt', demo: true};
let state: RescueTrackingState;
const setHidden = (hidden: boolean) => Object.defineProperty(document, 'hidden', {configurable: true, value: hidden});
const setOnline = (online: boolean) => Object.defineProperty(navigator, 'onLine', {configurable: true, value: online});
const settle = () => act(async () => {});

beforeEach(() => {
  vi.clearAllMocks();
  setHidden(false);
  setOnline(true);
  const date = new Date().toISOString();
  const fix = {sessionId: null, latitude: 10, longitude: 20, accuracy: 12, startedAt: date,
    capturedAt: date, receivedAt: date, expiresAt: new Date(Date.now() + 900_000).toISOString()};
  state = {reportId: 'receipt', active: true, assignmentRevision: 3, controlVersion: 4, sessionVersion: 7,
    assignment: {teamName: 'River Team', responderId: 'responder', assignedAt: date, status: 'on_the_way'},
    teamPoint: fix, victimPoint: {...fix, sessionId: 'shared-session'}, victimAccess: {allowed: false, canAllow: true, expiresAt: null},
    destination: null, permissions: {canGrant: true, canPublish: false, canAssign: true}};
  api.readRescueTracking.mockImplementation(async () => state);
  readLocation.mockImplementation(async () => ({version: 19, marker: state.victimPoint}));
  api.setVictimAccess.mockImplementation(async () => state);
  getUser.mockResolvedValue({data:{user:{id:props.ownerId}},error:null});
});
afterEach(() => {cleanup(); vi.useRealTimers();});

it('asks before loading tiles and grants access only for the displayed team and acknowledged GPS session', async () => {
  render(<RescueTrackingPanel {...props} mode="owner"/>);
  expect(await screen.findByText('River Team')).toBeVisible();
  expect(mapLoaded).not.toHaveBeenCalled();
  expect(screen.getByText(/OpenStreetMap receives the viewed map area/i)).toBeVisible();
  expect(api.setVictimAccess).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name: 'Allow River Team to see my location'}));
  await settle();
  expect(api.setVictimAccess).toHaveBeenCalledExactlyOnceWith('receipt', true, 3, true, 19, 'shared-session');
  fireEvent.click(screen.getByRole('button', {name: 'Load private map'}));
  expect(await screen.findByText('Private map surface')).toBeVisible();
});

it('blocks a grant when the acknowledged GPS session changes before the click', async () => {
  render(<RescueTrackingPanel {...props} mode="owner"/>);
  const allow = await screen.findByRole('button', {name: 'Allow River Team to see my location'});
  readLocation.mockResolvedValue({version: 20, marker: {...state.victimPoint, sessionId: 'new-session'}});
  fireEvent.click(allow);
  await settle();
  expect(api.setVictimAccess).not.toHaveBeenCalled();
});

it('keeps a revoked session ineligible when the owner reopens the receipt', async () => {
  state.victimAccess = {allowed: true, canAllow: false, expiresAt: state.victimPoint!.expiresAt};
  api.setVictimAccess.mockImplementation(async () => {
    state = {...state, victimAccess: {allowed: false, canAllow: false, expiresAt: null}};
    return state;
  });
  const receipt = render(<RescueTrackingPanel {...props} mode="owner"/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Remove team access'}));
  await screen.findByText(/Stop your current location share/);
  receipt.unmount();
  render(<RescueTrackingPanel {...props} mode="owner"/>);
  expect(await screen.findByText(/Stop your current location share/)).toBeVisible();
  expect(screen.queryByRole('button', {name: /Allow River Team/})).toBeNull();
});

it('removes an open map on account switch and drops late results from the old account', async () => {
  let change!: (event: string, value: {user: {id: string}}) => void;
  subscribe.mockImplementation(callback => {
    change = callback;
    change('INITIAL_SESSION', {user: {id: props.ownerId}});
    return {data: {subscription: {unsubscribe() {}}}};
  });
  render(<RescueTrackingPanel {...props} demo={false} mode="staff"/>);
  fireEvent.click(await screen.findByRole('button', {name: 'Load private map'}));
  await screen.findByText('Private map surface');
  let finish!: (value: RescueTrackingState) => void;
  api.readRescueTracking.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
  fireEvent(document, new Event('visibilitychange'));
  act(() => change('SIGNED_IN', {user: {id: 'other-user'}}));
  expect(screen.queryByText('Private map surface')).toBeNull();
  await act(async () => finish(state));
  expect(screen.queryByText('River Team')).toBeNull();
});

it('shows responders the verified destination until the exact owner grant is active and unexpired', async () => {
  vi.useFakeTimers();
  state.teamPoint = null;
  state.destination = {latitude: 2, longitude: 1, label: 'School'};
  render(<RescueTrackingPanel {...props} mode="responder"/>);
  await settle();
  expect(screen.queryByText('Report owner GPS')).toBeNull();
  expect(screen.getByText('School')).toBeVisible();
  state = {...state, victimAccess: {allowed: true, canAllow: false, expiresAt: new Date(Date.now() + 5600).toISOString()}};
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByText('Report owner GPS')).toBeVisible();
  expect(screen.queryByText('School')).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(600));
  expect(screen.queryByText('Report owner GPS')).toBeNull();
  expect(screen.getByText('School')).toBeVisible();
});

it('clears private tracking after a failed read, ignores late hidden reads and polls only on the visible network', async () => {
  vi.useFakeTimers();
  render(<RescueTrackingPanel {...props} mode="staff"/>);
  await settle();
  expect(screen.getByText('River Team')).toBeVisible();
  api.readRescueTracking.mockRejectedValueOnce(Error('forbidden'));
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(screen.queryByText('River Team')).toBeNull();
  let late!: (value: RescueTrackingState) => void;
  api.readRescueTracking.mockImplementationOnce(() => new Promise(resolve => {late = resolve;}));
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  act(() => {setHidden(true); fireEvent(document, new Event('visibilitychange'));});
  await act(async () => late(state));
  const calls = api.readRescueTracking.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(10000));
  expect(api.readRescueTracking).toHaveBeenCalledTimes(calls);
  expect(screen.queryByText('River Team')).toBeNull();
  await act(async () => {setHidden(false); fireEvent(document, new Event('visibilitychange'));});
  expect(screen.getByText('River Team')).toBeVisible();
  act(() => {setOnline(false); fireEvent(window, new Event('offline'));});
  expect(screen.queryByText('River Team')).toBeNull();
});

it.each(['capturedAt', 'receivedAt'] as const)('uses %s to age a fix and removes it after sixty seconds', async timestamp => {
  vi.useFakeTimers();
  state.victimPoint = null;
  state.teamPoint![timestamp] = new Date(Date.now() - 20000).toISOString();
  render(<RescueTrackingPanel {...props} mode="owner"/>);
  await settle();
  expect(screen.getByText('Current')).toBeVisible();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByText('Delayed')).toBeVisible();
  await act(async () => vi.advanceTimersByTimeAsync(40000));
  expect(screen.queryByText('Delayed')).toBeNull();
  expect(screen.queryByRole('button', {name: 'Load private map'})).toBeNull();
});

it('retains status and assignment drafts while accepted GPS fixes change', async () => {
  vi.useFakeTimers();
  render(<RescueAssignmentEditor {...props}/>);
  expect(api.readRescueTracking).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name: 'Manage rescue assignment'}));
  await settle();
  fireEvent.change(screen.getByLabelText('Rescue status'), {target: {value: 'arrived'}});
  fireEvent.change(screen.getByLabelText('Responder email'), {target: {value: 'new@example.test'}});
  state = {...state, teamPoint: {...state.teamPoint!, accuracy: 5}};
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByLabelText('Rescue status')).toHaveValue('arrived');
  expect(screen.getByLabelText('Responder email')).toHaveValue('new@example.test');
  fireEvent.click(screen.getByRole('button', {name: 'Save status'}));
  expect(api.setRescueStatus).toHaveBeenCalledExactlyOnceWith('receipt', true, 3, 4, 'arrived');
});

it('opens one responder task at a time without reading unopened reports', async () => {
  api.listRescueTasks.mockResolvedValue(['First', 'Second'].map(title => ({title, reportId: title, teamName: 'Rescue', status: 'arrived'})));
  render(<RescueTasks ownerId="responder" demo/>);
  const first = await screen.findByRole('button', {name: /First/});
  const second = screen.getByRole('button', {name: /Second/});
  expect(api.readRescueTracking).not.toHaveBeenCalled();
  fireEvent.click(first);
  await settle();
  fireEvent.click(second);
  await settle();
  expect(first).toHaveAttribute('aria-expanded', 'false');
  expect(second).toHaveAttribute('aria-expanded', 'true');
  expect(api.readRescueTracking.mock.calls).toEqual([['First', true], ['Second', true]]);
});

it('hides a loaded map and grant controls immediately while signout is pending',async()=>{
  let notify!:(_event:string,next:any)=>void;
  subscribe.mockImplementation((listener:typeof notify)=>{
    notify=listener;listener('INITIAL_SESSION',{user:{id:props.ownerId}});
    return {data:{subscription:{unsubscribe:vi.fn()}}};
  });
  render(<RescueTrackingPanel {...props} demo={false} mode="owner"/>);
  await settle();
  fireEvent.click(screen.getByRole('button',{name:'Load private map'}));
  await screen.findByText('Private map surface');
  act(()=>window.dispatchEvent(new Event('sahay-before-signout')));
  expect(screen.queryByText('Private map surface')).toBeNull();
  expect(screen.queryByRole('button',{name:/Allow River Team/})).toBeNull();
  act(()=>notify('TOKEN_REFRESHED',{user:{id:props.ownerId}}));
  expect(screen.queryByText('River Team')).toBeNull();
  await act(async()=>window.dispatchEvent(new Event('sahay-signout-failed')));
  expect(screen.queryByText('River Team')).toBeNull();
  expect(getUser).not.toHaveBeenCalled();
  cleanup();
  render(<RescueTrackingPanel {...props} demo={false} mode="owner"/>);
  expect(await screen.findByText('River Team')).toBeVisible();
  expect(screen.queryByText('Private map surface')).toBeNull();
});

it('shows the team GPS expiry and leaves the victim presentation deadline unlabelled', async () => {
  render(<RescueTrackingPanel {...props} mode="owner"/>);
  const team = (await screen.findByText('Team GPS')).closest('section')!;
  const victim = screen.getByText('Your GPS').closest('section')!;
  expect(team.querySelector('time')).toHaveAttribute('datetime', state.teamPoint!.expiresAt);
  expect(victim).toHaveTextContent('Current');
  expect(victim.querySelector('time')).toBeNull();
});

it('coalesces GPS refreshes while a slower authorized read is in flight',async()=>{
  render(<RescueTrackingPanel {...props} mode="responder"/>);
  await settle();
  let resolveRead!:(value:RescueTrackingState)=>void;
  api.readRescueTracking.mockImplementation(()=>new Promise(resolve=>{resolveRead=resolve;}));
  const previous=api.readRescueTracking.mock.calls.length;
  act(()=>{gpsOptions.onState?.();gpsOptions.onState?.();});
  expect(api.readRescueTracking).toHaveBeenCalledTimes(previous+1);
  await act(async()=>resolveRead({...state,assignment:{...state.assignment!,teamName:'Fresh team'}}));
  expect(screen.getByText('Fresh team')).toBeVisible();
});

const locationAcknowledged='sahay-report-location-acknowledged';
function acknowledge(reportId=props.reportId){window.dispatchEvent(new CustomEvent(locationAcknowledged,{detail:{reportId}}));}

it('coalesces location acknowledgements during a read and immediately rereads once after the old snapshot completes',async()=>{
 vi.useFakeTimers();const old=structuredClone(state);let complete!:(value:RescueTrackingState)=>void;
 api.readRescueTracking.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
 render(<RescueTrackingPanel {...props} mode="owner"/>);expect(api.readRescueTracking).toHaveBeenCalledTimes(1);
 act(()=>{acknowledge();acknowledge();});expect(api.readRescueTracking).toHaveBeenCalledTimes(1);
 state={...state,assignment:{...state.assignment!,teamName:'Fresh acknowledged team'}};
 await act(async()=>complete(old));expect(api.readRescueTracking).toHaveBeenCalledTimes(2);expect(screen.getByText('Fresh acknowledged team')).toBeVisible();
});

it('ignores unrelated, hidden, offline and revoked-account acknowledgements and clears private state after account cancellation',async()=>{
 vi.useFakeTimers();const account=new AbortController(),access={signal:account.signal,reject:vi.fn()};
 const view=render(<AccountAccessContext.Provider value={access}><RescueTrackingPanel {...props} mode="owner"/></AccountAccessContext.Provider>);await settle();
 const before=api.readRescueTracking.mock.calls.length;act(()=>acknowledge('unrelated'));expect(api.readRescueTracking).toHaveBeenCalledTimes(before);
 act(()=>{setHidden(true);fireEvent(document,new Event('visibilitychange'));acknowledge();});await act(async()=>vi.advanceTimersByTimeAsync(5000));expect(api.readRescueTracking).toHaveBeenCalledTimes(before);
 await act(async()=>{setHidden(false);fireEvent(document,new Event('visibilitychange'));});expect(api.readRescueTracking).toHaveBeenCalledTimes(before+1);
 act(()=>{setOnline(false);fireEvent(window,new Event('offline'));acknowledge();});await act(async()=>vi.advanceTimersByTimeAsync(5000));expect(api.readRescueTracking).toHaveBeenCalledTimes(before+1);
 await act(async()=>{setOnline(true);fireEvent(window,new Event('online'));});expect(api.readRescueTracking).toHaveBeenCalledTimes(before+2);
 act(()=>account.abort());expect(screen.queryByText('River Team')).toBeNull();act(()=>acknowledge());await act(async()=>vi.advanceTimersByTimeAsync(5000));expect(api.readRescueTracking).toHaveBeenCalledTimes(before+2);
 view.unmount();act(()=>acknowledge());expect(api.readRescueTracking).toHaveBeenCalledTimes(before+2);
});

it('discards a queued old-report acknowledgement when the report and owner change',async()=>{
 vi.useFakeTimers();const old=structuredClone(state);let complete!:(value:RescueTrackingState)=>void;
 api.readRescueTracking.mockImplementation((id:string)=>id===props.reportId?new Promise(resolve=>{complete=resolve;}):Promise.resolve({...state,reportId:id,assignment:{...state.assignment!,teamName:'New report team'}}));
 const view=render(<RescueTrackingPanel {...props} mode="owner"/>);act(()=>acknowledge());
 view.rerender(<RescueTrackingPanel {...props} reportId="new-report" ownerId="new-owner" mode="owner"/>);await settle();
 await act(async()=>complete(old));act(()=>acknowledge());expect(api.readRescueTracking.mock.calls).toEqual([[props.reportId,true],['new-report',true]]);expect(screen.getByText('New report team')).toBeVisible();expect(screen.queryByText('River Team')).toBeNull();
});

it('hides an invalidated private victim point while preserving an already loaded map until a fresh read completes',async()=>{
 render(<RescueTrackingPanel {...props} mode="owner"/>);await settle();fireEvent.click(screen.getByRole('button',{name:'Load private map'}));await screen.findByText('Private map surface');
 let complete!:(value:RescueTrackingState)=>void;api.readRescueTracking.mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
 act(()=>acknowledge());expect(screen.getByText('Private map surface')).toBeVisible();expect(screen.queryByRole('button',{name:'Allow River Team to see my location'})).toBeNull();expect(mapLoaded.mock.calls.at(-1)?.[0].victim).toBeNull();
 await act(async()=>complete(state));expect(screen.getByText('Private map surface')).toBeVisible();expect(screen.getByRole('button',{name:'Allow River Team to see my location'})).toBeVisible();
});
