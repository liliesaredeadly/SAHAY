import {expect,it,vi} from 'vitest';
import {deliverableAlerts,weatherPass} from '../services/weather-notifications';
import {notificationConfig,supportedPushEndpoint} from '../domains/notifications/config';
import type {RainWarningResult} from '../domains/weather/types';
import {readRainWarnings} from '../domains/weather/warnings';
import {sendNotification} from 'web-push';

vi.mock('../domains/weather/warnings', () => ({readRainWarnings: vi.fn()}));
vi.mock('web-push', () => ({sendNotification: vi.fn()}));

const now=Date.parse('2026-07-01T12:00:00Z');
const warning={id:'cap-1',eventKey:'rain-1',references:[],issuer:'IMD',issuedAt:'2026-07-01T11:00:00Z',sourceUrl:'https://sachet.ndma.gov.in/',
  district:'Kolkata',state:'West Bengal',headline:'Heavy rain',description:'Heavy rain expected',instruction:'Read the official bulletin.',severity:'Severe',
  language:'en',effectiveAt:'2026-07-01T11:00:00Z',expiresAt:'2026-07-01T15:00:00Z'};
const result:RainWarningResult={warnings:[warning],cancellations:[],district:warning.district,state:warning.state,sourceUrl:warning.sourceUrl,checkedAt:warning.issuedAt};

it('reports an expired subscription cleanup failure and retries it on the next pass', async () => {
  const device = {id:'device', endpoint:'https://fcm.googleapis.com/fcm/send/expired', keys:{}};
  const recipient = {owner_id:'owner', version:'v', devices:[device], state:warning.state, district:warning.district, language:'en'};
  const config: NodeJS.ProcessEnv = {NODE_ENV:'test', WEATHER_VAPID_PUBLIC:'a'.repeat(87), WEATHER_VAPID_PRIVATE:'b'.repeat(43), WEATHER_VAPID_SUBJECT:'mailto:fixture@example.test'};
  const removeOwned = vi.fn().mockResolvedValueOnce({error:{message:'private database diagnostic'}}).mockResolvedValueOnce({error:null});
  const rpc = vi.fn((name: string, _args: unknown) => {
    if (name === 'weather_recipient_page') return {abortSignal: async () => ({data:[recipient], error:null})};
    if (name === 'claim_weather_notice') return Promise.resolve({data:'claim', error:null});
    return Promise.resolve({error:null});
  });
  const db = {rpc, from:(table: string) => ({delete: () => table === 'weather_devices'
    ? {eq: () => ({eq: removeOwned})}
    : {lt: async () => ({error:null})}})};
  const signal = new AbortController().signal;
  vi.useFakeTimers();
  vi.setSystemTime(now);
  try {
    vi.mocked(readRainWarnings).mockResolvedValue(result);
    vi.mocked(sendNotification).mockRejectedValue(Object.assign(new Error('expired endpoint'), {statusCode:410}));
    await expect(weatherPass(db as never, signal, config)).rejects.toThrow(/^Some weather deliveries are pending$/);
    await weatherPass(db as never, signal, config);
    expect(removeOwned).toHaveBeenCalledTimes(2);
    expect(removeOwned).toHaveBeenCalledWith('owner_id', recipient.owner_id);
    const acknowledgements = rpc.mock.calls.filter(([name]) => name === 'finish_weather_notice');
    expect(acknowledgements).toHaveLength(2);
    for (const [, args] of acknowledgements) expect(args).toMatchObject({p_claim:'claim', p_sent:false});
  } finally {vi.useRealTimers();}
});
it('skips disabled channels and retries a failed retention cleanup on the next configured pass',async()=>{
  const purge=vi.fn().mockResolvedValueOnce({error:{message:'private database details'}}).mockResolvedValueOnce({error:null});
  const db={
    rpc:vi.fn(()=>({abortSignal:async()=>({data:[],error:null})})),
    from:vi.fn(()=>({delete:()=>({lt:purge})})),
  };
  const config: NodeJS.ProcessEnv = {NODE_ENV:'test', WEATHER_VAPID_PUBLIC:'a'.repeat(87),WEATHER_VAPID_PRIVATE:'b'.repeat(43),WEATHER_VAPID_SUBJECT:'mailto:fixture@example.test'};
  const signal=new AbortController().signal;
  await weatherPass(db as never,signal,{NODE_ENV:'test'});
  expect(db.rpc).not.toHaveBeenCalled();
  expect(db.from).not.toHaveBeenCalled();
  await expect(weatherPass(db as never,signal,config)).rejects.toThrow(/^Weather notification retention cleanup unavailable$/);
  await weatherPass(db as never,signal,config);
  expect(purge).toHaveBeenCalledTimes(2);
});
it('sends only active warnings and detects substantive changes independently of poll/issuance time',()=>{
  const first=deliverableAlerts(result,now)[0];
  expect(first.body).toContain('Kolkata');
  expect(deliverableAlerts({...result,warnings:[{...warning,id:'reissue',issuedAt:'2026-07-01T11:10:00Z'}]},now)[0].hash).toBe(first.hash);
  expect(deliverableAlerts({...result,warnings:[{...warning,instruction:'Updated official instruction.'}]},now)[0].hash).not.toBe(first.hash);
  expect(deliverableAlerts(result,now+4*3600000)).toEqual([]);
  expect(deliverableAlerts(result,now-2*3600000)).toEqual([]);
});
it('only processes explicit recent cancellations and allows configured push destinations',()=>{
  expect(deliverableAlerts({...result,warnings:[],cancellations:[warning]},now)[0].cancel).toBe(true);
  expect(deliverableAlerts({...result,warnings:[],cancellations:[warning]},now+86400000)).toEqual([]);
  expect(supportedPushEndpoint('https://fcm.googleapis.com/fcm/send/opaque')).toBe(true);
  expect(supportedPushEndpoint('https://example.invalid/push')).toBe(false);
  expect(notificationConfig({} as NodeJS.ProcessEnv)).toEqual({pushPublicKey:null,smsAvailable:false,geocodingAvailable:false});
});
