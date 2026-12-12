// @vitest-environment jsdom
import {act, cleanup, render, screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach, expect, it, vi} from 'vitest';
import RescuePage from '../app/rescue/page';

type Listener = (event:string, session:{user:{id:string}} | null) => void;
const {listeners,router,getUser,weatherRead,rpc}=vi.hoisted(()=>({listeners:new Set<Listener>(),router:{refresh:vi.fn()},getUser:vi.fn(),weatherRead:vi.fn(),rpc:vi.fn()}));
vi.mock('next/navigation',()=>({useRouter:()=>router}));
vi.mock('../lib/supabase/guards',()=>({requireProfile:async()=>({id:'responder-fixture',role:'citizen',displayName:'Fixture'})}));
vi.mock('../lib/supabase/browser',()=>({createClient:()=>({
  auth:{getUser,onAuthStateChange:(listener:Listener)=>{
    listeners.add(listener);
    listener('INITIAL_SESSION',{user:{id:'responder-fixture'}});
    return {data:{subscription:{unsubscribe:()=>listeners.delete(listener)}}};
  }},
  from:()=>({select:()=>({eq:()=>({maybeSingle:weatherRead})})}),
  rpc,
})}));
vi.mock('../domains/notifications/device',()=>({bindNotificationArea:async()=>{},bindNotificationOwner:async()=>{}}));
afterEach(()=>{cleanup();localStorage.clear();listeners.clear();vi.unstubAllGlobals();router.refresh.mockClear();});
beforeEach(()=>{
  getUser.mockReset().mockResolvedValue({data:{user:{id:'responder-fixture'}},error:null});
  weatherRead.mockReset().mockResolvedValue({data:null,error:true});
  rpc.mockReset().mockResolvedValue({data:[],error:null});
  localStorage.setItem('sahay-area:responder-fixture',JSON.stringify({
    state:'Maharashtra',district:'Mumbai',language:'en',landmark:'Fixture landmark',latitude:null,longitude:null,
  }));
  vi.stubGlobal('fetch',async()=>Response.json({}));
});

it.each([null,'other-account'])('hides the responder’s saved area and private shell when the account becomes %s', async id=>{
  localStorage.setItem('sahay-area:responder-fixture',JSON.stringify({
    state:'Maharashtra',district:'Mumbai',language:'en',landmark:'Fixture landmark',latitude:null,longitude:null,
  }));
  vi.stubGlobal('fetch',async()=>Response.json({}));
  render(await RescuePage());
  await screen.findByText('Fixture landmark');
  act(()=>{for(const listener of listeners)listener(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null);});
  expect(screen.queryByText('Fixture landmark')).toBeNull();
  expect(screen.queryByRole('navigation',{name:'Citizen navigation'})).toBeNull();
  expect(router.refresh).toHaveBeenCalled();
});

it('waits for fresh server identity before mounting the cached rescue shell',async()=>{
  getUser.mockImplementation(()=>new Promise(()=>{}));
  render(await RescuePage());
  await act(async()=>{});
  expect(screen.queryByText('Fixture landmark')).toBeNull();
  expect(screen.queryByRole('navigation',{name:'Citizen navigation'})).toBeNull();
  expect(getUser).toHaveBeenCalledOnce();
});

it('hides the cached shell when the SDK identity matches but server authentication is denied',async()=>{
  getUser.mockResolvedValue({data:{user:null},error:{status:401}});
  render(await RescuePage());
  await act(async()=>{});
  expect(screen.queryByText('Fixture landmark')).toBeNull();
  await waitFor(()=>expect(router.refresh).toHaveBeenCalled());
});

it.each(['weather','rescue'] as const)('closes the cached shell after a later explicit %s authentication denial',async source=>{
  let complete!:(value:unknown)=>void;
  const pending=new Promise(resolve=>{complete=resolve;});
  (source==='weather'?weatherRead:rpc).mockReturnValueOnce(pending);
  render(await RescuePage());
  await screen.findByText('Fixture landmark');
  await act(async()=>{complete({data:null,error:{message:'JWT expired'},status:401});await pending;});
  await waitFor(()=>expect(screen.queryByText('Fixture landmark')).toBeNull());
  expect(router.refresh).toHaveBeenCalled();
});

it('retains a verified owner’s area when only the rescue assignment is forbidden',async()=>{
  rpc.mockResolvedValue({data:null,error:{message:'FORBIDDEN'},status:400});
  render(await RescuePage());
  await screen.findByText('Fixture landmark');
  await act(async()=>{});
  expect(screen.getByText('Fixture landmark')).toBeTruthy();
  expect(router.refresh).not.toHaveBeenCalled();
});

it('discards a late server identity confirmation after the local account changes',async()=>{
  let complete!:(value:unknown)=>void;
  const pending=new Promise(resolve=>{complete=resolve;});
  getUser.mockReturnValueOnce(pending);
  render(await RescuePage());
  act(()=>{for(const listener of listeners)listener('SIGNED_IN',{user:{id:'other-account'}});});
  await act(async()=>{complete({data:{user:{id:'responder-fixture'}},error:null});await pending;});
  expect(screen.queryByText('Fixture landmark')).toBeNull();
});
