import {afterEach,expect,it,vi} from 'vitest';
import {request} from './api';
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('bounds a stalled request without retrying a mutation',async()=>{
 vi.useFakeTimers();let calls=0;
 vi.stubGlobal('fetch',(_path:string,init:RequestInit)=>{calls++;return new Promise((_resolve,reject)=>init.signal?.addEventListener('abort',()=>reject(init.signal?.reason)));});
 const pending=request('/api/actions',{method:'POST',body:'{}'});const outcome=expect(pending).rejects.toMatchObject({code:'REQUEST_TIMEOUT'});
 await vi.advanceTimersByTimeAsync(20001);await outcome;expect(calls).toBe(1);
});
it('preserves caller cancellation and does not wait for the deadline',async()=>{
 vi.stubGlobal('fetch',(_path:string,init:RequestInit)=>new Promise((_resolve,reject)=>init.signal?.addEventListener('abort',()=>reject(init.signal?.reason))));
 const controller=new AbortController();const pending=request('/api/incidents',{signal:controller.signal});controller.abort();await expect(pending).rejects.toMatchObject({name:'AbortError'});
});
