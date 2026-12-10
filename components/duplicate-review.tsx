'use client';
import {canReview} from '../types/domain';
import {formatTimestamp} from '../lib/dates';
import {useState} from 'react';
import type {Incident} from '../types/domain';
import {Modal} from './modal';
import {Button} from './ui/button';
import {useWorkspace} from './workspace-provider';
import {humanise,unknown} from './domain-format';
import {errorMessage} from '../hooks/api';
function comparisonSource(incident:Incident) {
 const originals=incident.reports.filter(report=>report.incidentId===incident.id);
 const report=originals.find(item=>item.reportedLocation?.trim())??originals[0];
 if (report?.reportedLocation) return {report,location:report.reportedLocation};
 const location=incident.reportedLocation?.trim();
 if (location) {
   for (const item of originals) {
     const evidence=incident.evidence.find(e=>['reportedLocation','location'].includes(e.field)
       && e.quote.toLowerCase().includes(location.toLowerCase())
       && ((e.source==='text' && item.originalText.includes(e.quote)) ||
         (e.source==='transcript' && item.media.some(asset=>asset.transcript?.includes(e.quote)))));
     if (evidence) return {report:item,location,quote:evidence.quote};
   }
 }
 return {report,location:null};
}
export function DuplicateReview({source,candidate,onClose}:{source:Incident;candidate:Incident;onClose:()=>void}){
 const {profile,linkDuplicate,busy}=useWorkspace(),[notes,setNotes]=useState(''),[ack,setAck]=useState(false),[error,setError]=useState<string|null>(null),[done,setDone]=useState(false);
 const evidence=[comparisonSource(source),comparisonSource(candidate)];
 const [sourceLocation,candidateLocation]=evidence.map(item=>item.location);
 const sameCategory=source.disasterDomain!==null&&source.disasterDomain===candidate.disasterDomain;
 const minutesApart=Math.round(Math.abs(Date.parse(source.createdAt)-Date.parse(candidate.createdAt))/60000);
 const eligible=Boolean(sameCategory&&sourceLocation&&candidateLocation&&sourceLocation.trim().toLowerCase()===candidateLocation.trim().toLowerCase()&&source.id!==candidate.id);
 return <Modal title="Compare possible duplicate" onClose={onClose} wide><div className="modal-content"><p>A shared place alone does not establish a shared event. Compare original sources and timing; keep uncertain incidents separate.</p><div className="duplicate-grid">{[source,candidate].map((incident,index)=><section key={incident.id} className="duplicate-block"><h3>{index===0?'Selected source':'Candidate source'}</h3><blockquote className="source-block">{evidence[index].report?.originalText||evidence[index].quote||'No written source'}</blockquote><p className="detail-note">Source location · {unknown(index===0?sourceLocation:candidateLocation)}<br/>{formatTimestamp(incident.createdAt)}<br/>Incident category · {incident.disasterDomain?humanise(incident.disasterDomain):'Unassessed'}</p></section>)}</div>{Number.isFinite(minutesApart)&&<p className="detail-note">The sources were received {minutesApart} minutes apart.</p>}{!eligible&&<p className="info-notice">Both sources need a matching, grounded location and assessed incident category before linking.</p>}{error&&<p className="error-notice" role="alert">{error}</p>}{done?<p className="success-notice">Duplicate link recorded. All original sources and audit history are preserved.</p>:<><label className="checkbox-label"><input type="checkbox" checked={ack} disabled={!eligible||!canReview(profile.role)} onChange={event=>setAck(event.target.checked)}/>I checked the source evidence and timing and confirm the selected report belongs to the candidate event.</label><label className="field-label">Evidence for linking<textarea className="text-area" value={notes} onChange={event=>setNotes(event.target.value)} maxLength={2000}/></label><p className="detail-note">Candidate becomes the canonical incident. People counts are never summed automatically.</p></>}</div><div className="modal-footer"><Button variant="outline" onClick={onClose}>{done?'Done':'Keep separate'}</Button>{!done&&<Button disabled={!eligible||!ack||notes.trim().length<3||busy||!canReview(profile.role)} onClick={()=>{setError(null);void linkDuplicate(source.id,candidate.id,notes.trim()).then(()=>setDone(true)).catch(cause=>setError(errorMessage(cause)));}}>Confirm duplicate link</Button>}</div></Modal>;
}
