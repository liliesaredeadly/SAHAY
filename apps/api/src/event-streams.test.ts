import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {EventStreams} from './event-streams';

beforeEach(()=>vi.useFakeTimers());
afterEach(()=>vi.useRealTimers());
const sink=()=>({write:vi.fn(()=>true),close:vi.fn()});

it('bounds parallel subscriptions per session, IP and process and releases every permit',()=>{
  const hub=new EventStreams(async()=>1,{perSession:2,perIp:3,total:4});
  const a=hub.acquire('a','ip1'), b=hub.acquire('a','ip1');
  expect(()=>hub.acquire('a','ip2')).toThrow(/limit/i);
  const c=hub.acquire('b','ip1');
  expect(()=>hub.acquire('c','ip1')).toThrow(/limit/i);
  const d=hub.acquire('c','ip2');
  expect(()=>hub.acquire('d','ip3')).toThrow(/limit/i);
  a.release();a.release();
  expect(()=>hub.acquire('d','ip3').release()).not.toThrow();
  b.release();c.release();d.release();hub.close();
});

it('shares one revision poll per session and never overlaps a slow poll',async()=>{
  let resolve!:(value:number)=>void;
  const poll=vi.fn(()=>new Promise<number>(done=>{resolve=done;}));
  const hub=new EventStreams(poll);
  const a=hub.acquire('same','ip').start(sink()), b=hub.acquire('same','ip').start(sink());
  await vi.advanceTimersByTimeAsync(10_000);
  expect(poll).toHaveBeenCalledTimes(1);
  resolve(7);await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(2500);
  expect(poll).toHaveBeenCalledTimes(2);
  a();b();hub.close();
});

it('ends expired, failed and backpressured streams and frees their capacity',async()=>{
  const hub=new EventStreams(async()=>1,{perSession:1,lifetimeMs:5000});
  const slow=sink();slow.write.mockReturnValue(false);
  hub.acquire('slow','ip').start(slow);
  await vi.advanceTimersByTimeAsync(0);
  expect(slow.close).toHaveBeenCalledOnce();
  const active=sink();hub.acquire('slow','ip').start(active);
  await vi.advanceTimersByTimeAsync(5000);
  expect(active.close).toHaveBeenCalledOnce();
  hub.close();
  const failure=new EventStreams(async()=>{throw Error('database unavailable');});
  const target=sink();failure.acquire('a','ip').start(target);
  await vi.advanceTimersByTimeAsync(0);
  expect(target.close).toHaveBeenCalledOnce();failure.close();
});

it('shutdown closes streams and delayed reads cannot write after release',async()=>{
  let resolve!:(value:number)=>void;
  const hub=new EventStreams(()=>new Promise<number>(done=>{resolve=done;}));
  const target=sink();hub.acquire('a','ip').start(target);
  const writes=target.write.mock.calls.length;
  hub.close();resolve(3);await vi.advanceTimersByTimeAsync(0);
  expect(target.close).toHaveBeenCalledOnce();expect(target.write).toHaveBeenCalledTimes(writes);
  expect(vi.getTimerCount()).toBe(0);
});
