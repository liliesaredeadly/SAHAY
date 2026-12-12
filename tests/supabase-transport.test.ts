import {afterEach,expect,it,vi} from 'vitest';
import {boundedSupabaseFetch} from '../lib/supabase/transport';
afterEach(()=>vi.unstubAllGlobals());
it('preserves caller cancellation and imposes a finite server request deadline',async()=>{
 const caller=new AbortController();
 const fetch=vi.fn(async(_input:unknown,init:RequestInit)=>{
  expect(init.signal).toBeInstanceOf(AbortSignal);
  caller.abort();expect(init.signal!.aborted).toBe(true);
  return new Response('{}');
 });
 vi.stubGlobal('fetch',fetch);
 await boundedSupabaseFetch('https://fixture.invalid',{signal:caller.signal});
 expect(fetch).toHaveBeenCalledOnce();
});
it('actually aborts an unresponsive SDK transport',async()=>{
 vi.stubGlobal('fetch',(_input:unknown,init:RequestInit)=>new Promise((_resolve,reject)=>{
  init.signal!.addEventListener('abort',()=>reject(init.signal!.reason),{once:true});
 }));
 await expect(boundedSupabaseFetch('https://fixture.invalid')).rejects.toHaveProperty('name','TimeoutError');
},20_000);
