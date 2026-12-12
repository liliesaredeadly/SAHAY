'use client';
import {useEffect,useState,type FormEvent} from 'react';
import type {QueueQuery} from '../domains/review/query';
import {canReview} from '../types/domain';
import {request,errorMessage} from '../hooks/api';
import {queueRank} from '../hooks/incident-feed';
import {useWorkspace} from './workspace-provider';
import {useAccountAccess} from './account-access';
import {Button} from './ui/button';
import {Modal} from './modal';
import {OperationsAudit} from './operations-audit';
type Thresholds=Partial<Record<'S0'|'S1'|'S2'|'S3'|'S4'|'unknown',number>>;
export function QueueControls({query}:{query:QueueQuery}){
 const workspace=useWorkspace(),access=useAccountAccess();
 const [thresholds,setThresholds]=useState<Thresholds>({}),[policyError,setPolicyError]=useState(''),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[now,setNow]=useState(Date.now());
 useEffect(()=>{if(workspace.demo)return;const controller=new AbortController(),signal=access?AbortSignal.any([controller.signal,access.signal]):controller.signal;void request<{policy:{thresholds:Thresholds}}>('/api/incidents/policy',{signal}).then(data=>setThresholds(data.policy.thresholds)).catch(cause=>{if(!signal.aborted)setPolicyError(errorMessage(cause));});const timer=setInterval(()=>setNow(Date.now()),60000);return()=>{controller.abort();clearInterval(timer);};},[workspace.demo,access]);
 if(workspace.demo)return null;
 const waiting=workspace.incidents.filter(i=>{const rank=queueRank(i),limit=thresholds[rank<5?`S${rank}` as keyof Thresholds:'unknown'];return i.status==='active'&&limit!==undefined&&now-new Date(i.createdAt).getTime()>=limit*60000;});
 async function download(){setBusy(true);setError('');try{const signal=access?AbortSignal.any([access.signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000);const response=await fetch('/api/incidents/export',{method:'POST',credentials:'same-origin',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(query)});if(!response.ok){if(response.status===401)access?.reject();const data=await response.json();throw new Error(typeof data.error==='string'?data.error:'The export could not be prepared.');}const blob=await response.blob();signal.throwIfAborted();const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download='sahay-incidents.csv';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(cause){setError(errorMessage(cause));}finally{setBusy(false);}}
 async function save(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=new FormData(event.currentTarget),next:Thresholds={};for(const key of ['S0','S1','S2','S3','S4','unknown'] as const){const value=form.get(key);if(value)next[key]=Number(value);}setBusy(true);setError('');try{const data=await request<{policy:{thresholds:Thresholds}}>('/api/incidents/policy',{method:'POST',signal:access?.signal,body:JSON.stringify({thresholds:next,notes:form.get('notes')})});setThresholds(data.policy.thresholds);setPolicyError('');setOpen(false);workspace.notify('Waiting flags updated. Review and escalation remain manual.');}catch(cause){setError(errorMessage(cause));}finally{setBusy(false);}}
 return <div className="detail-section"><div className="detail-tools">{canReview(workspace.profile.role)&&<Button size="sm" variant="outline" disabled={busy||workspace.loading} onClick={()=>void download()}>Export filtered summary</Button>}{workspace.profile.role==='administrator'&&<Button size="sm" variant="ghost" onClick={()=>{setError('');setOpen(true);}}>Configure waiting flags</Button>}</div>
 {canReview(workspace.profile.role)&&<OperationsAudit scope="settings" label="Policy and export history"/>}
 <p className="detail-note">{policyError?'Waiting policy unavailable: '+policyError:Object.keys(thresholds).length?`${waiting.length} loaded active incidents exceed the configured waiting time since reporting.`:'Waiting flags are disabled until an administrator sets thresholds.'} Flags require human review and manual escalation.</p>
 {waiting.length>0&&<details><summary>Review waiting incidents</summary><ul>{waiting.map(i=><li key={i.id}>{i.title} · {Math.floor((now-new Date(i.createdAt).getTime())/60000)} minutes since reporting{i.escalatedAt?' · Already escalated':''}</li>)}</ul></details>}
 {error&&!open&&<p role="alert" className="error-notice">{error}</p>}
 {open&&<Modal title="Configure waiting flags" onClose={()=>{if(!busy)setOpen(false);}}><form onSubmit={save}><div className="modal-content"><p>Minutes since the incident was reported, by current queue priority (including unresolved need urgency). Blank disables that priority. Flags do not change severity, reserve resources or dispatch assistance.</p>{(['S0','S1','S2','S3','S4','unknown'] as const).map(key=><label key={key} className="field-label">{key==='unknown'?'Unassessed':`Priority ${key.slice(1)}`}<input className="ui-input" name={key} type="number" min={1} max={10080} step={1} defaultValue={thresholds[key]??''}/></label>)}<label className="field-label">Reason / operator notes<textarea className="text-area" name="notes" required minLength={3} maxLength={2000}/></label>{error&&<p role="alert">{error}</p>}</div><div className="modal-footer"><Button type="submit" disabled={busy}>{busy?'Saving…':'Save waiting flags'}</Button></div></form></Modal>}
 </div>;
}
