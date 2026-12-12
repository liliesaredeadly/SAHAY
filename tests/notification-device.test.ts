// @vitest-environment jsdom
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {bindNotificationOwner,bindNotificationArea} from '../domains/notifications/device';

const entries=new Map<string,Response>();
const close=vi.fn();
const cache={
  match:vi.fn(async(key:string)=>entries.get(key)?.clone()),
  put:vi.fn(async(key:string,value:Response)=>{entries.set(key,value);}),
  delete:vi.fn(async(key:string)=>entries.delete(key)),
};
beforeEach(()=>{
  entries.clear();close.mockReset();cache.match.mockClear();cache.put.mockClear();cache.delete.mockClear();
  vi.stubGlobal('caches',{open:async()=>cache});
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{getRegistration:async()=>({getNotifications:async()=>[{close}]})}});
});
afterEach(()=>vi.unstubAllGlobals());

it('leaves a newer owner and its notifications intact when an old owner signs out',async()=>{
  await bindNotificationOwner('new-owner');
  await bindNotificationArea('new-owner',{state:'Kerala',district:'Kannur'});
  await bindNotificationOwner(null,'old-owner');
  expect(await entries.get('/citizen/push-owner')?.text()).toBe('new-owner');
  expect(entries.has('/citizen/push-area')).toBe(true);
  expect(close).not.toHaveBeenCalled();
});

it('clears a matching old binding even if the next account has not bound notifications yet',async()=>{
  await bindNotificationOwner('old-owner');
  await bindNotificationArea('old-owner',{state:'Kerala',district:'Kannur'});
  await bindNotificationOwner(null,'old-owner');
  expect(entries.has('/citizen/push-owner')).toBe(false);
  expect(entries.has('/citizen/push-area')).toBe(false);
  expect(close).toHaveBeenCalledOnce();
});

it('serializes a new owner binding after an already-started old cleanup',async()=>{
  await bindNotificationOwner('old-owner');
  let release!:()=>void,seen!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const started=new Promise<void>(resolve=>{seen=resolve;});
  cache.delete.mockImplementationOnce(async(key:string)=>{seen();await pending;return entries.delete(key);});
  const clearing=bindNotificationOwner(null,'old-owner');
  await started;
  const next=bindNotificationOwner('new-owner');
  const area=bindNotificationArea('new-owner',{state:'Kerala',district:'Kannur'});
  release();
  await Promise.all([clearing,next,area]);
  expect(await entries.get('/citizen/push-owner')?.text()).toBe('new-owner');
  expect(JSON.parse(await entries.get('/citizen/push-area')!.text())).toEqual(['new-owner','Kerala','Kannur']);
});
