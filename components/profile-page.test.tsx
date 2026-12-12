// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ProfilePage} from './profile-page';

type Session={user:{id:string}}|null;
const {signOut,bind,router,listeners}=vi.hoisted(()=>({signOut:vi.fn(),bind:vi.fn(),
  router:{replace:vi.fn(),refresh:vi.fn()},listeners:new Set<(event:string,next:Session)=>void>()}));
vi.mock('next/navigation',()=>({useRouter:()=>router}));
vi.mock('../lib/supabase/browser',()=>({createClient:()=>({auth:{signOut,onAuthStateChange:(listener:(event:string,next:Session)=>void)=>{
  listeners.add(listener);listener('INITIAL_SESSION',{user:{id:'staff-one'}});
  return {data:{subscription:{unsubscribe:()=>listeners.delete(listener)}}};
}}})}));
vi.mock('../domains/notifications/device',()=>({bindNotificationOwner:bind}));
vi.mock('./workspace-provider',()=>({useWorkspace:()=>({demo:false,profile:{id:'staff-one',role:'operator',displayName:'Staff fixture'},renameProfile:vi.fn()})}));
vi.mock('./staff-requests',()=>({StaffRequests:()=>null}));
beforeEach(()=>{signOut.mockReset().mockResolvedValue({error:null});bind.mockReset().mockResolvedValue(true);router.replace.mockReset();router.refresh.mockReset();});
afterEach(()=>{cleanup();listeners.clear();});
function account(event:string,id:string|null){act(()=>{for(const listener of listeners)listener(event,id?{user:{id}}:null);});}

it('stops location collection and clears only this profile’s notification binding before navigation',async()=>{
  const stop=vi.fn();window.addEventListener('sahay-before-signout',stop);
  try {
    render(<ProfilePage/>);
    fireEvent.click(screen.getByRole('button',{name:'Sign out securely'}));
    await waitFor(()=>expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(stop).toHaveBeenCalledOnce();
    expect(bind).toHaveBeenCalledWith(null,'staff-one');
    expect(bind.mock.invocationCallOrder[0]).toBeLessThan(router.replace.mock.invocationCallOrder[0]);
  } finally {window.removeEventListener('sahay-before-signout',stop);}
});

it('retains notification context when logout fails and allows retry',async()=>{
  signOut.mockResolvedValue({error:new Error('Temporary sign-out failure')});
  render(<ProfilePage/>);
  fireEvent.click(screen.getByRole('button',{name:'Sign out securely'}));
  await screen.findByRole('alert');
  expect(bind).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
  expect(screen.getByRole('button',{name:'Sign out securely'})).toBeEnabled();
});

it('clears only the old owner and does not navigate a newer account after an old signout response',async()=>{
  let complete!:(value:unknown)=>void;
  signOut.mockImplementation(()=>new Promise(resolve=>{complete=resolve;}));
  render(<ProfilePage/>);
  fireEvent.click(screen.getByRole('button',{name:'Sign out securely'}));
  account('SIGNED_IN','staff-two');
  await act(async()=>complete({error:null}));
  expect(bind).toHaveBeenCalledWith(null,'staff-one');
  expect(router.replace).not.toHaveBeenCalled();
});

it('does not redirect a replacement session that begins while old binding cleanup is pending',async()=>{
  let complete!:(value:boolean)=>void;
  bind.mockImplementation(()=>new Promise(resolve=>{complete=resolve;}));
  render(<ProfilePage/>);
  fireEvent.click(screen.getByRole('button',{name:'Sign out securely'}));
  await waitFor(()=>expect(bind).toHaveBeenCalledOnce());
  account('SIGNED_OUT',null);account('SIGNED_IN','staff-two');
  await act(async()=>complete(true));
  expect(router.replace).not.toHaveBeenCalled();
});
