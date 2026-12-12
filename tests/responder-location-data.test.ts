import {afterEach, beforeEach, expect, it, vi} from 'vitest';

const {rpc} = vi.hoisted(() => ({rpc: vi.fn()}));
vi.mock('../lib/supabase/browser', () => ({createClient: () => ({rpc})}));
import {readResponderLocation, shareResponderLocation, stopResponderLocation,
  setDemoResponderLocationActive, visibleResponderMarker} from '../components/responder-location-data';

let report: string;
const input = {teamName:'River rescue team', status:'on_the_way' as const,
  latitude:22.5903, longitude:88.3704, confirmed:true};
beforeEach(() => {report=crypto.randomUUID(); rpc.mockReset(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));});
afterEach(() => vi.useRealTimers());

it('publishes a confirmed manual team position and returns it only for that demo report', async () => {
  const state = await shareResponderLocation(report,true,0,{...input,teamName:'  River rescue team  '});
  expect(state).toEqual({version:1,marker:{teamName:'River rescue team',status:'on_the_way',latitude:22.5903,longitude:88.3704,
    updatedAt:'2026-12-10T12:00:00.000Z',expiresAt:'2026-12-10T12:30:00.000Z'}});
  expect(await readResponderLocation(report,true)).toEqual(state);
  expect(await readResponderLocation(crypto.randomUUID(),true)).toEqual({version:0,marker:null});
});

it.each([
  {confirmed:false}, {teamName:' '}, {teamName:'x'.repeat(81)}, {teamName:'Rescue\nteam'},
  {status:'unknown' as 'on_the_way'}, {latitude:91}, {longitude:-181}, {latitude:NaN}, {longitude:Infinity},
])('rejects an unconfirmed or invalid position before changing a receipt: %j', async change => {
  await expect(shareResponderLocation(report,true,0,{...input,...change})).rejects.toMatchObject({code:'INVALID_RESPONSE_LOCATION'});
  expect(await readResponderLocation(report,true)).toEqual({version:0,marker:null});
});

it('updates the latest version and prevents delayed writes after stop', async () => {
  await shareResponderLocation(report,true,0,input);
  await expect(shareResponderLocation(report,true,0,input)).rejects.toMatchObject({code:'VERSION_CONFLICT'});
  expect((await shareResponderLocation(report,true,1,{...input,status:'arrived',latitude:22.6})).marker).toMatchObject({status:'arrived',latitude:22.6});
  expect(await stopResponderLocation(report,true,2)).toEqual({version:3,marker:null});
  await expect(shareResponderLocation(report,true,2,input)).rejects.toMatchObject({code:'VERSION_CONFLICT'});
});

it('expires a position after thirty minutes and rejects a late save using its old version', async () => {
  const saved=await shareResponderLocation(report,true,0,input);
  vi.advanceTimersByTime(30*60_000);
  expect(visibleResponderMarker(saved.marker,Date.now())).toBeNull();
  expect(await readResponderLocation(report,true)).toEqual({version:2,marker:null});
  await expect(shareResponderLocation(report,true,1,input)).rejects.toMatchObject({code:'VERSION_CONFLICT'});
  expect(await readResponderLocation(report,true)).toEqual({version:2,marker:null});
});

it('clears a closed demo report and never revives its position on reopening', async () => {
  await shareResponderLocation(report,true,0,input);
  setDemoResponderLocationActive(report,false);
  expect(await readResponderLocation(report,true)).toEqual({version:2,marker:null});
  await expect(shareResponderLocation(report,true,2,input)).rejects.toMatchObject({code:'INACTIVE_REPORT'});
  setDemoResponderLocationActive(report,true);
  expect(await readResponderLocation(report,true)).toEqual({version:2,marker:null});
  await expect(shareResponderLocation(report,true,1,input)).rejects.toMatchObject({code:'VERSION_CONFLICT'});
});

it('uses the authenticated RPC and preserves the report and version boundary', async () => {
  rpc.mockResolvedValue({data:{version:9,marker:null},error:null});
  expect(await shareResponderLocation(report,false,8,input)).toEqual({version:9,marker:null});
  expect(rpc).toHaveBeenCalledWith('change_responder_location',{p_report_id:report,p_version:8,p_action:'share',
    p_team_name:'River rescue team',p_status:'on_the_way',p_latitude:22.5903,p_longitude:88.3704,p_confirmed:true});
  await stopResponderLocation(report,false,9);
  expect(rpc).toHaveBeenLastCalledWith('change_responder_location',{p_report_id:report,p_version:9,p_action:'stop'});
});

it('gives an actionable missing-migration error without reflecting database details', async () => {
  rpc.mockResolvedValue({data:null,error:{code:'PGRST202',message:'private database detail'}});
  await expect(readResponderLocation(report,false)).rejects.toThrow(/migration 013/i);
  await expect(readResponderLocation(report,false)).rejects.not.toThrow('private database detail');
});

it('fails closed for malformed response coordinates', async () => {
  rpc.mockResolvedValue({data:{version:1,marker:{...input,longitude:999,updatedAt:'2026-12-10T12:00:00Z',expiresAt:'2026-12-10T12:30:00Z'}},error:null});
  await expect(readResponderLocation(report,false)).rejects.toThrow(/unavailable/i);
});
