import {afterEach,expect,it,vi} from 'vitest';
import {createClient} from '../lib/supabase/browser';
vi.mock('../lib/supabase/env',()=>({publicSupabaseEnv:()=>({url:'https://fixture.invalid',key:'synthetic-public-publishable-key'})}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});
it('bounds a real browser SDK RPC and preserves cancellation supplied by the caller',async()=>{
 vi.useFakeTimers();vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{const controller=new AbortController();setTimeout(()=>controller.abort(new DOMException('Deadline reached','TimeoutError')),ms);return controller.signal;});
 vi.stubGlobal('fetch',(_input:unknown,init:RequestInit)=>new Promise((_resolve,reject)=>init.signal?.addEventListener('abort',()=>reject(init.signal?.reason),{once:true})));
 const client=createClient(),caller=new AbortController();const cancelled=Promise.resolve(client.rpc('read_report_location',{p_report_id:'synthetic'}).abortSignal(caller.signal));await vi.advanceTimersByTimeAsync(1);caller.abort();expect((await cancelled).error).toBeTruthy();
 let settled=false;const timed=Promise.resolve(client.rpc('read_report_location',{p_report_id:'synthetic'})).then(value=>{settled=true;return value;});await vi.advanceTimersByTimeAsync(14999);expect(settled).toBe(false);await vi.advanceTimersByTimeAsync(2);expect(settled).toBe(true);expect((await timed).error).toBeTruthy();
});
