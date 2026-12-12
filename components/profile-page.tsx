'use client';
import{useState,type FormEvent}from'react';
import Link from'next/link';
import{useRouter}from'next/navigation';
import{LogOut,ShieldCheck}from'lucide-react';
import{createClient}from'../lib/supabase/browser';
import{useWorkspace}from'./workspace-provider';
import{initials,humanise}from'./domain-format';
import{errorMessage}from'../hooks/api';
import{Button}from'./ui/button';
import{Card}from'./ui/card';
import{Input}from'./ui/input';
import {StaffRequests} from './staff-requests';
import {bindNotificationOwner} from '../domains/notifications/device';

export function ProfilePage(){const workspace=useWorkspace(),router=useRouter(),[name,setName]=useState(workspace.profile.displayName),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);const save=async(event:FormEvent)=>{event.preventDefault();setBusy(true);setError(null);try{await workspace.renameProfile(name.trim());}catch(cause){setError(errorMessage(cause));}finally{setBusy(false);}};const signOut=async()=>{
 setBusy(true);setError(null);
 window.dispatchEvent(new Event('sahay-before-signout'));
 let replaced=false,signedOut=false,unsubscribe=()=>{};
 try {
  const client=createClient();
  const {data:{subscription}}=client.auth.onAuthStateChange((event,next)=>{
   if(event==='SIGNED_OUT')signedOut=true;
   else if(next?.user.id && (next.user.id!==workspace.profile.id || signedOut && event==='SIGNED_IN'))replaced=true;
  });
  unsubscribe=()=>subscription.unsubscribe();
  if(replaced)return;
  const {error:signOutError}=await client.auth.signOut();
  if(signOutError)throw signOutError;
  await bindNotificationOwner(null,workspace.profile.id).catch(()=>{});
  if(replaced)return;
  router.replace('/login');router.refresh();
 } catch(cause) {if(!replaced)setError(errorMessage(cause));}
 finally {unsubscribe();if(!replaced)setBusy(false);}
};return <><div className="page-heading"><div><div className="eyebrow">YOUR HUMAN ROLE</div><h1>People make the decisions.</h1><p>Your identity and permissions stay separate from model assessments.</p></div></div><div className="profile-layout"><Card className="profile-card"><div className="avatar">{initials(workspace.profile.displayName)}</div><h2>{workspace.profile.displayName}</h2><p className="muted" style={{fontSize:11}}>{workspace.demo?'Synthetic browser operator':'Authenticated workspace member'}</p><dl className="detail-facts"><div><dt>Access role</dt><dd>{humanise(workspace.profile.role)}</dd></div><div><dt>Session</dt><dd>{workspace.demo?'Demo · Browser state only':'Supabase authenticated'}</dd></div></dl>{error&&<p className="error-notice" role="alert">{error}</p>}<form onSubmit={event=>void save(event)}><label className="field-label">Display name<Input value={name} maxLength={80} required onChange={event=>setName(event.target.value)}/></label><Button type="submit" disabled={busy||!name.trim()||name.trim()===workspace.profile.displayName}>{busy?'Saving…':'Save display name'}</Button></form>{!workspace.demo&&<Button variant="outline" onClick={()=>void signOut()} disabled={busy}><LogOut aria-hidden="true"/>Sign out securely</Button>}{workspace.demo&&<Button asChild variant="outline"><Link href="/login">Sign in to a real workspace</Link></Button>}</Card><Card className="info-panel"><ShieldCheck style={{color:'#7fa8df',marginBottom:12}} aria-hidden="true"/><h3>Access is intentional.</h3><p>Administrators manage roles. Operators review incidents and update need statuses. Field viewers can inspect permitted sources without changing operational records.</p><p>Your role is enforced by server checks and database policies. Changing a browser label cannot grant permissions.</p><p>Every human action records an audit entry. Nothing is automatically dispatched.</p>{workspace.demo&&<p>This demo role is illustrative and is never used to authorize cloud access.</p>}</Card>{!workspace.demo && workspace.profile.role === 'administrator' && <StaffRequests/>}</div></>;}
