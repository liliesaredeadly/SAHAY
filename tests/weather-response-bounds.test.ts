import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {capUrl} from '../domains/weather/cap';
import {activeUrl,stateFeedUrl} from '../domains/weather/sachet';
import type {RainWarning,RainWarningResult} from '../domains/weather/types';

const now=Date.parse('2026-12-12T00:00:00Z'),url='http://localhost/api/weather?district=Wayanad&state=KL';
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).byteLength;
function warning(id='1'):RainWarning{return {id,eventKey:'sachet:'+id,references:[],issuer:'Synthetic Kerala SDMA',issuedAt:new Date(now-60_000).toISOString(),sourceUrl:capUrl(id),district:'Wayanad',state:'Kerala',headline:'Synthetic heavy rain',description:'',instruction:'Read the synthetic bulletin.',severity:'Severe',language:'en-in',effectiveAt:new Date(now-60_000).toISOString(),expiresAt:new Date(now+86400_000).toISOString()};}
function result(warnings:RainWarning[]):RainWarningResult{return {warnings,cancellations:[],district:'Wayanad',state:'Kerala',sourceUrl:'https://sachet.ndma.gov.in/',checkedAt:new Date(now).toISOString()};}
async function routeFor(value:RainWarningResult){
  vi.doMock('../domains/weather/warnings',async()=>({...await vi.importActual<typeof import('../domains/weather/warnings')>('../domains/weather/warnings'),readRainWarnings:vi.fn().mockResolvedValue(value)}));
  return (await import('../app/api/weather/route')).GET;
}
async function unavailable(response:Response){
  expect(response.status).toBe(503);expect(response.headers.get('cache-control')).toBe('no-store');
  const body=await response.json();expect(body).not.toHaveProperty('warnings');expect(body.sourceUrl).toBe('https://sachet.ndma.gov.in/');
}
beforeEach(()=>{vi.resetModules();vi.doUnmock('../domains/weather/warnings');vi.useFakeTimers();vi.setSystemTime(now);});
afterEach(()=>{vi.doUnmock('../domains/weather/warnings');vi.unstubAllGlobals();vi.clearAllTimers();vi.useRealTimers();});

it('rejects a real valid CAP whose description fallback expands the JSON beyond 4.5MB',async()=>{
  const feed=stateFeedUrl('KL'),description='Heavy rain '+'x'.repeat(2_400_000);
  const xml=`<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>IN-1_1</identifier><sender>Kerala-SDMA</sender><sent>${new Date(now-60_000).toISOString()}</sent><status>Actual</status><scope>Public</scope><msgType>Alert</msgType><info><language>en-IN</language><event>Heavy Rain</event><effective>${new Date(now-60_000).toISOString()}</effective><expires>${new Date(now+86400_000).toISOString()}</expires><senderName>Kerala SDMA</senderName><severity>Severe</severity><description>${description}</description><instruction>Read the synthetic bulletin.</instruction><area><areaDesc>Wayanad</areaDesc><geocode><valueName>LGD District Code</valueName><value>567</value></geocode></area></info></alert>`;
  expect(new TextEncoder().encode(xml).byteLength).toBeLessThan(4_000_000);
  const data=new Map([[activeUrl,JSON.stringify([{identifier:'1',alert_source:'Kerala SDMA',disseminated:true}])],[feed,`<rss><channel><link>${feed}</link><item><link>${capUrl('1')}</link><pubDate>${new Date(now).toUTCString()}</pubDate></item></channel></rss>`],[capUrl('1'),xml]]);
  const fetcher=vi.fn<typeof fetch>(async input=>new Response(data.get(String(input))));vi.stubGlobal('fetch',fetcher);
  const {createRainWarningReader}=await import('../domains/weather/warnings');
  const full=await createRainWarningReader(fetcher,()=>now)({district:'Wayanad',state:'KL'});
  expect(full.warnings).toHaveLength(1);expect(full.warnings[0].headline).toBe(description);expect(full.warnings[0].description).toBe(description);expect(bytes(full)).toBeGreaterThan(4_500_000);
  const {GET}=await import('../app/api/weather/route');await unavailable(await GET(new Request(url)));
});

it('rejects aggregate overflow without returning a smaller partial warning list',async()=>{
  const first={...warning('1'),description:'x'.repeat(2_100_000)},second={...warning('2'),description:'y'.repeat(2_100_000)};
  expect(bytes(result([first]))).toBeLessThan(4_000_000);expect(bytes(result([second]))).toBeLessThan(4_000_000);
  const full=result([first,second]);expect(bytes(full)).toBeGreaterThan(4_000_000);
  const GET=await routeFor(full);await unavailable(await GET(new Request(url)));
});

it('preserves the complete exact 4MB UTF8 boundary and rejects one additional byte',async()=>{
  const full=result([warning()]),padding=4_000_000-bytes(full);
  full.warnings[0].description='é'.repeat(Math.floor(padding/2))+(padding%2?'x':'');expect(bytes(full)).toBe(4_000_000);
  let GET=await routeFor(full),response=await GET(new Request(url));
  expect(response.status).toBe(200);expect(response.headers.get('content-type')).toBe('application/json');expect(response.headers.get('cache-control')).toBe('no-store');
  const body=await response.text();expect(new TextEncoder().encode(body).byteLength).toBe(4_000_000);expect(JSON.parse(body)).toEqual(full);
  vi.resetModules();full.warnings[0].description+='x';expect(bytes(full)).toBe(4_000_001);GET=await routeFor(full);await unavailable(await GET(new Request(url)));
});
