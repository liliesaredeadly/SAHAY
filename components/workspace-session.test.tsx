// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import Layout from '../app/(workspace)/layout';
import {demoIncidents, demoProfile} from '../lib/demo';
import {useWorkspace} from './workspace-provider';

type Listener = (event:string, session:{user:{id:string}} | null) => void;
const {listeners,router} = vi.hoisted(() => ({listeners:new Set<Listener>(), router:{refresh:vi.fn()}}));
vi.mock('next/navigation', () => ({useRouter:() => router}));
vi.mock('../lib/supabase/guards', () => ({requireProfile:async () => demoProfile}));
vi.mock('../lib/supabase/browser', () => ({createClient:() => ({auth:{
  onAuthStateChange: (listener:Listener) => {
    listeners.add(listener);
    listener('INITIAL_SESSION', {user:{id:demoProfile.id}});
    return {data:{subscription:{unsubscribe:() => listeners.delete(listener)}}};
  },
}})}));
vi.mock('../hooks/use-realtime', () => ({useRealtime:() => {}}));
vi.mock('./workspace-shell', () => ({WorkspaceShell:({children}:{children:React.ReactNode}) => children}));

function feed(title:string, profile=demoProfile) {
  return Response.json({incidents:[{...demoIncidents[0],title}],profile,stats:null,nextCursor:null});
}
function Fixture() {
  const {incidents,reload} = useWorkspace();
  return <section><button onClick={()=>void reload()}>Refresh fixture</button>
    {incidents.map(item=><p key={item.id}>{item.title}</p>)}</section>;
}
function auth(event:string, id:string|null) {
  act(() => {for (const listener of listeners) listener(event, id ? {user:{id}} : null);});
}
beforeEach(() => {router.refresh.mockClear();});
afterEach(() => {cleanup(); vi.unstubAllGlobals(); listeners.clear();});

it('removes a loaded staff workspace when another tab signs out', async () => {
  vi.stubGlobal('fetch', async (path:string) => path === '/api/config' ? Response.json({}) : feed('Original fixture'));
  render(await Layout({children:<Fixture/>}));
  await screen.findByText('Original fixture');
  auth('SIGNED_OUT', null);
  expect(screen.queryByText('Original fixture')).toBeNull();
  expect(screen.queryByRole('button', {name:'Refresh fixture'})).toBeNull();
  expect(router.refresh).toHaveBeenCalled();
});

it('discards an old staff read after an account switch and return', async () => {
  let complete!: (response:Response) => void;
  const pending = new Promise<Response>(resolve => {complete=resolve;});
  let reads=0;
  vi.stubGlobal('fetch', async (path:string) => {
    if (path === '/api/config') return Response.json({});
    reads++;
    return reads === 2 ? pending : feed(reads === 1 ? 'Original fixture' : 'Fresh fixture');
  });
  render(await Layout({children:<Fixture/>}));
  await screen.findByText('Original fixture');
  fireEvent.click(screen.getByRole('button', {name:'Refresh fixture'}));
  auth('SIGNED_IN', 'different-account');
  expect(screen.queryByRole('button', {name:'Refresh fixture'})).toBeNull();
  auth('SIGNED_IN', demoProfile.id);
  await screen.findByText('Fresh fixture');
  await act(async () => {complete(feed('Old response')); await pending;});
  expect(screen.queryByText('Old response')).toBeNull();
  expect(screen.getByText('Fresh fixture')).toBeTruthy();
});

it('waits for server confirmation of the staff identity before showing children and preserves them on token refresh', async () => {
  let complete!: (response:Response) => void;
  let reads=0;
  const pending=new Promise<Response>(resolve => {complete=resolve;});
  vi.stubGlobal('fetch', async (path:string) => {
    if(path==='/api/config')return Response.json({});
    reads++;
    return pending;
  });
  render(await Layout({children:<Fixture/>}));
  await waitFor(()=>expect(reads).toBe(1));
  expect(screen.queryByRole('button',{name:'Refresh fixture'})).toBeNull();
  await act(async()=>{complete(feed('Confirmed fixture'));await pending;});
  const button=screen.getByRole('button',{name:'Refresh fixture'});
  auth('TOKEN_REFRESHED',demoProfile.id);
  expect(screen.getByRole('button',{name:'Refresh fixture'})).toBe(button);
  expect(reads).toBe(1);
});

it.each(['unauthenticated','forbidden','different identity','different role'])('closes the staff view when the feed reports %s', async reason=>{
  const response=() => {
    if (reason==='unauthenticated' || reason==='forbidden') return Response.json({}, {status:reason==='unauthenticated'?401:403});
    return feed('Unverified fixture', reason==='different identity' ? {...demoProfile,id:'different-account'} : {...demoProfile,role:'citizen'});
  };
  let reads=0;
  vi.stubGlobal('fetch', async (path:string) => path==='/api/config' ? Response.json({}) : ++reads===1 ? feed('Original fixture') : response());
  render(await Layout({children:<Fixture/>}));
  await screen.findByText('Original fixture');
  fireEvent.click(screen.getByRole('button',{name:'Refresh fixture'}));
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Refresh fixture'})).toBeNull());
  expect(screen.queryByText('Unverified fixture')).toBeNull();
  await waitFor(()=>expect(router.refresh).toHaveBeenCalled());
});

it('rechecks the same account after a denied session is replaced', async ()=>{
  let reads=0;
  vi.stubGlobal('fetch', async (path:string) => path==='/api/config' ? Response.json({})
    : ++reads===2 ? Response.json({}, {status:401}) : feed(reads===1?'First session':'Replacement session'));
  render(await Layout({children:<Fixture/>}));
  await screen.findByText('First session');
  fireEvent.click(screen.getByRole('button',{name:'Refresh fixture'}));
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Refresh fixture'})).toBeNull());
  auth('SIGNED_OUT',null);
  auth('SIGNED_IN',demoProfile.id);
  await screen.findByText('Replacement session');
});

it('rejects a profile update that completes after sign-out', async ()=>{
  let complete!: (response:Response) => void;
  let signal:AbortSignal | null | undefined;
  const pending=new Promise<Response>(resolve=>{complete=resolve;});
  vi.stubGlobal('fetch', async (path:string,init:RequestInit) => {
    if (path==='/api/profile') {signal=init.signal;return pending;}
    return path==='/api/config' ? Response.json({}) : feed('Confirmed fixture');
  });
  const saved=vi.fn(), failed=vi.fn();
  function ProfileAction() {
    const {renameProfile}=useWorkspace();
    return <button onClick={()=>void renameProfile('Example').then(saved,failed)}>Save fixture</button>;
  }
  render(await Layout({children:<ProfileAction/>}));
  fireEvent.click(await screen.findByRole('button',{name:'Save fixture'}));
  auth('SIGNED_OUT',null);
  expect(signal?.aborted).toBe(true);
  await act(async()=>{complete(Response.json({}));await pending;});
  await waitFor(()=>expect(failed).toHaveBeenCalledOnce());
  expect(saved).not.toHaveBeenCalled();
});
