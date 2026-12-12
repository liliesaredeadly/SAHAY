import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createRainWarningReader} from '../domains/weather/warnings';
import {activeUrl,stateFeedUrl} from '../domains/weather/sachet';
import {capUrl} from '../domains/weather/cap';

const now=Date.parse('2026-12-12T00:00:00Z'),feed=stateFeedUrl('KL');
const query={district:'Wayanad',state:'KL',language:'en'};
const url='http://localhost/api/weather?district=Wayanad&state=KL';
function resources(count:number){
  const ids=Array.from({length:count},(_,index)=>String(index+1));
  return new Map([
    [activeUrl,JSON.stringify(ids.map(identifier=>({identifier,alert_source:'Kerala SDMA',disseminated:true})))],
    [feed,`<rss><channel><link>${feed}</link>${ids.map(id=>`<item><link>${capUrl(id)}</link><pubDate>${new Date(now).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`],
    ...ids.map(id=>[capUrl(id),`<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>IN-${id}_1</identifier><sender>Kerala-SDMA</sender><sent>${new Date(now-60_000).toISOString()}</sent><status>Actual</status><scope>Public</scope><msgType>Alert</msgType><info><language>en-IN</language><event>Heavy Rain</event><effective>${new Date(now-60_000).toISOString()}</effective><expires>${new Date(now+86400_000).toISOString()}</expires><senderName>Kerala SDMA</senderName><severity>Severe</severity><headline>Synthetic heavy rain</headline><instruction>Read the synthetic bulletin.</instruction><area><areaDesc>Wayanad</areaDesc><geocode><valueName>LGD District Code</valueName><value>567</value></geocode></area></info></alert>`] as [string,string]),
  ]);
}
function observe<T>(promise:Promise<T>){const result:{value?:T;error?:unknown}={};promise.then(value=>{result.value=value;},error=>{result.error=error;});return result;}
function delayed(data:Map<string,string>,milliseconds:number,all=false){
  let cancelled=0;
  const request=vi.fn<typeof fetch>((input,init)=>{
    const key=String(input),body=data.get(key);if(body===undefined)return Promise.resolve(new Response(null,{status:503}));
    if(!all&&!key.includes('FetchXMLFile'))return Promise.resolve(new Response(body));
    return new Promise((resolve,reject)=>{
      const signal=init?.signal;
      const abort=()=>{cancelled++;clearTimeout(timer);reject(signal?.reason??new DOMException('Cancelled','AbortError'));};
      const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve(new Response(body));},milliseconds);
      if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
    });
  });
  return {request,cancelled:()=>cancelled};
}

beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(now);});
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});

it('bounds a 600-document API refresh at 25 seconds, cancels its active batch and never returns partial all-clear',async()=>{
  const upstream=delayed(resources(600),7000);vi.stubGlobal('fetch',upstream.request);
  const {GET}=await import('../app/api/weather/route');const result=observe(GET(new Request(url)));
  await vi.advanceTimersByTimeAsync(25_001);
  expect(result.value?.status).toBe(503);
  expect(result.value!.headers.get('cache-control')).toBe('no-store');
  const failure=await result.value!.json();expect(failure).not.toHaveProperty('warnings');expect(failure.sourceUrl).toBe('https://sachet.ndma.gov.in/');
  const started=upstream.request.mock.calls.filter(([input])=>String(input).includes('FetchXMLFile')).length;
  expect(started).toBeLessThanOrEqual(24);expect(upstream.cancelled()).toBe(6);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(upstream.request.mock.calls.filter(([input])=>String(input).includes('FetchXMLFile'))).toHaveLength(started);
});

it('cancels promptly when the caller leaves even if an upstream fetch ignores abort',async()=>{
  const signals:AbortSignal[]=[];
  vi.stubGlobal('fetch',vi.fn<typeof fetch>((_input,init)=>{signals.push(init!.signal!);return new Promise(()=>{});}));
  const {GET}=await import('../app/api/weather/route');const caller=new AbortController();
  const result=observe(GET(new Request(url,{signal:caller.signal})));await vi.advanceTimersByTimeAsync(0);
  caller.abort();await vi.advanceTimersByTimeAsync(0);
  expect(result.value?.status).toBe(503);expect(signals).toHaveLength(2);expect(signals.every(signal=>signal.aborted)).toBe(true);
  expect(await result.value!.json()).not.toHaveProperty('warnings');
});

it('aborts a stalled response body and releases its reader instead of waiting for another document',async()=>{
  let cancelled=0;
  const body=new ReadableStream({cancel(){cancelled++;}});
  vi.stubGlobal('fetch',vi.fn<typeof fetch>(async input=>String(input)===activeUrl?new Response(body):new Response(resources(0).get(feed))));
  const {GET}=await import('../app/api/weather/route');const caller=new AbortController();
  const result=observe(GET(new Request(url,{signal:caller.signal})));await vi.advanceTimersByTimeAsync(0);
  caller.abort();await vi.advanceTimersByTimeAsync(0);
  expect(result.value?.status).toBe(503);expect(cancelled).toBe(1);
});

it('does not let one aborted reader poison another caller sharing the same refresh',async()=>{
  const upstream=delayed(resources(1),1000,true),read=createRainWarningReader(upstream.request,()=>Date.now());
  const caller=new AbortController(),cancelled=observe(read(query,{signal:caller.signal})),other=observe(read(query));
  caller.abort();await vi.advanceTimersByTimeAsync(0);
  expect(cancelled.error).toBeDefined();expect(other.value).toBeUndefined();expect(upstream.cancelled()).toBe(0);
  await vi.advanceTimersByTimeAsync(2001);
  expect(other.value?.warnings).toHaveLength(1);expect(upstream.request).toHaveBeenCalledTimes(3);
});

it('preserves the worker default reader behavior for a complete refresh longer than 25 seconds',async()=>{
  const upstream=delayed(resources(30),7000),read=createRainWarningReader(upstream.request,()=>Date.now());
  const result=observe(read(query));await vi.advanceTimersByTimeAsync(25_001);expect(result.value).toBeUndefined();
  await vi.advanceTimersByTimeAsync(10_000);expect(result.value?.warnings).toHaveLength(30);expect(result.error).toBeUndefined();
});

it('allows a fresh retry after every waiter aborted without reusing a cancelled pending entry',async()=>{
  const data=resources(0),counts=new Map<string,number>();
  const request=vi.fn<typeof fetch>(input=>{
    const key=String(input),count=(counts.get(key)??0)+1;counts.set(key,count);
    return count===1?new Promise(()=>{}):Promise.resolve(new Response(data.get(key)));
  });
  const read=createRainWarningReader(request,()=>Date.now()),caller=new AbortController();
  const first=observe(read(query,{signal:caller.signal}));caller.abort();await vi.advanceTimersByTimeAsync(0);
  expect(first.error).toBeDefined();
  const retry=observe(read(query));await vi.advanceTimersByTimeAsync(0);
  expect(retry.value?.warnings).toEqual([]);expect(retry.error).toBeUndefined();expect(request).toHaveBeenCalledTimes(4);
});

it('does no upstream work for an already disconnected caller',async()=>{
  const request=vi.fn<typeof fetch>();vi.stubGlobal('fetch',request);
  const {GET}=await import('../app/api/weather/route'),caller=new AbortController();caller.abort();
  const response=await GET(new Request(url,{signal:caller.signal}));
  expect(response.status).toBe(503);expect(request).not.toHaveBeenCalled();
});
