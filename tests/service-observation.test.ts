import {expect,it,vi} from 'vitest';
import {createServiceObserver,observationCode} from '../services/service-observation';
it('records allowlisted outcomes and coalesces successful transport observations',async()=>{
  let now=0;
  const write=vi.fn(async()=>{}),observer=createServiceObserver(write,()=>now);
  await observer('storage',true);await observer('storage',true);
  expect(write).toHaveBeenCalledTimes(1);
  now=61_000;await observer('storage',true);expect(write).toHaveBeenCalledTimes(2);
  await observer('storage',false,'HTTP_ERROR');expect(write).toHaveBeenCalledTimes(3);
  await observer('storage',true);expect(write).toHaveBeenCalledTimes(4);
  expect(write).toHaveBeenLastCalledWith('storage',true,'OK');
});
it('telemetry failure never turns accepted work into a failed report',async()=>{
  const observer=createServiceObserver(async()=>{throw Error('database down');});
  await expect(observer('provider',false,'RATE_LIMITED')).resolves.toBeUndefined();
  expect(observationCode({status:429,code:'secret user content'})).toBe('RATE_LIMITED');
  expect(observationCode({code:'RESPONSE_TOO_LARGE'})).toBe('INVALID_RESPONSE');
});
