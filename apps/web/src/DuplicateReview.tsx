import { useEffect, useState } from 'react';
import { Check, Link2, LoaderCircle, MapPin } from 'lucide-react';
import type { Report } from '../../../packages/core/src/types';
import { api, errorMessage } from './api';
import { capitalise, displayValue } from './feed';
import { Modal } from './Modal';

export function DuplicateReview({source,candidateId,onClose,onGrouped}:{source:Report;candidateId:string;onClose:()=>void;onGrouped:(reports:Report[])=>void}) {
 const [candidate,setCandidate]=useState<Report|null>(null),[error,setError]=useState<string|null>(null),[acknowledged,setAcknowledged]=useState(false),[busy,setBusy]=useState(false),[grouped,setGrouped]=useState(false);
 useEffect(()=>{const controller=new AbortController();void api<{report:Report}>(`/reports/${encodeURIComponent(candidateId)}`,{signal:controller.signal}).then(data=>setCandidate(data.report)).catch(cause=>{if(!controller.signal.aborted)setError(errorMessage(cause));});return ()=>controller.abort();},[candidateId]);
 const sourceLocation=source.reportedLocation??source.extraction?.location;
 const candidateLocation=candidate?.reportedLocation??candidate?.extraction?.location;
 const missing=!sourceLocation||!candidateLocation;
 const locationsAgree=!missing&&sourceLocation.trim().toLowerCase()===candidateLocation.trim().toLowerCase();
 const eligible=Boolean(candidate&&locationsAgree&&source.verificationStatus!=='rejected'&&candidate.verificationStatus!=='rejected'&&source.id!==candidate.id);
 const confirm=async()=>{
  if(!eligible||!acknowledged||!candidate)return;
  setBusy(true);setError(null);
  try{const data=await api<{groupId:string;reports:Report[]}>('/groups',{method:'POST',body:JSON.stringify({reportIds:[source.id,candidate.id]})});onGrouped(data.reports);setGrouped(true);}catch(cause){setError(errorMessage(cause));}finally{setBusy(false);}
 };
 const sourceCard=(report:Report,label:string)=><section className="duplicate-source" aria-label={label}><h3>{label}</h3><div className="source-label">{report.id.slice(0,18)} · {new Date(report.createdAt).toLocaleString()}</div><blockquote className="source-quote">{report.message||'No caption provided'}</blockquote><div className="duplicate-source-place"><MapPin aria-hidden="true"/>{displayValue(report.reportedLocation??report.extraction?.location)}</div><dl className="review-facts"><div><dt>People in this source</dt><dd>{displayValue(report.extraction?.people)}</dd></div><div><dt>Priority</dt><dd>{capitalise(report.priority)}</dd></div></dl></section>;
 return <Modal title="Review possible duplicate" onClose={onClose} wide><div className="dialog-body"><p>A shared place alone does not prove a shared event. Read both original sources; keep uncertain reports separate.</p>{error&&<div className="inline-error" role="alert">{error}</div>}{candidate?<><div className="duplicate-comparison">{sourceCard(source,'Selected source')}{sourceCard(candidate,'Candidate source')}</div>{missing?<p className="inline-info">Missing source location: these reports cannot be grouped. An operator assessment does not replace source location evidence.</p>:!locationsAgree?<p className="inline-info">The source locations differ. These reports must remain separate until their source evidence supports the same place.</p>:<p className="notice-caption">Source locations agree. Confirm only if the event and timing also match. People counts are never added together.</p>}{grouped?<p className="inline-info" role="status"><Check size={14} style={{display:'inline',marginRight:5}} aria-hidden="true"/>Group recorded. Both original sources and their review histories are preserved.</p>:<label className="duplicate-ack"><input type="checkbox" checked={acknowledged} disabled={!eligible||busy} onChange={event=>setAcknowledged(event.target.checked)}/>I reviewed both original sources and confirm they describe the same event.</label>}</>:!error?<p className="queue-help">Opening candidate source…</p>:null}</div><div className="dialog-actions"><button type="button" className="secondary" onClick={onClose}>{grouped?'Done':'Keep separate'}</button>{!grouped&&<button type="button" className="primary" disabled={!eligible||!acknowledged||busy} onClick={()=>void confirm()}>{busy?<LoaderCircle className="spin" aria-hidden="true"/>:<Link2 aria-hidden="true"/>}Confirm same event</button>}</div></Modal>;
}
