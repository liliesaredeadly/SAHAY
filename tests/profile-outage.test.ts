import {beforeEach,expect,it,vi} from 'vitest';
import {requireProfile} from '../lib/supabase/guards';
const {getUser,single,redirect}=vi.hoisted(()=>({getUser:vi.fn(),single:vi.fn(),redirect:vi.fn((path:string)=>{throw Error('REDIRECT:'+path);})}));
vi.mock('next/navigation',()=>({redirect}));
vi.mock('../lib/supabase/env',()=>({isSupabaseConfigured:()=>true}));
vi.mock('../lib/supabase/server',()=>({createClient:async()=>({auth:{getUser},from:()=>({select:()=>({eq:()=>({single})})})})}));
beforeEach(()=>{vi.clearAllMocks();getUser.mockResolvedValue({data:{user:{id:'fixture'}},error:null});single.mockResolvedValue({data:{id:'fixture',role:'citizen',display_name:'Synthetic'},error:null});});
it('keeps an auth outage distinct from an invalid session',async()=>{
  getUser.mockResolvedValue({data:{user:null},error:{name:'AuthRetryableFetchError',status:503}});
  await expect(requireProfile()).rejects.toThrow(/temporarily unavailable/);
  expect(redirect).not.toHaveBeenCalled();
  getUser.mockResolvedValue({data:{user:null},error:null});
  await expect(requireProfile()).rejects.toThrow('REDIRECT:/login');
});
it('does not send a database outage to setup or expose database details',async()=>{
  single.mockResolvedValue({data:null,error:{code:'08006',message:'PRIVATE DATABASE CONTENT'}});
  await expect(requireProfile()).rejects.toThrow('Your profile service is temporarily unavailable. Please retry.');
  expect(redirect).not.toHaveBeenCalled();
});
