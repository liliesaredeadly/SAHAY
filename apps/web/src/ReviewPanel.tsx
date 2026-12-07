import { useState, type FormEvent } from 'react';
import { AlertCircle, Check, ClipboardList, FileClock, LoaderCircle, MapPin, Pencil, RotateCcw, ShieldCheck, X } from 'lucide-react';
import type { Assessment, AuditEvent, Priority, Report, ReviewAction } from '../../../packages/core/src/types';
import { api, errorMessage } from './api';
import { capitalise, displayValue, reviewStatus } from './feed';
import { Modal } from './Modal';

export interface ReviewPanelProps { report: Report; onAction: (action: ReviewAction) => Promise<void>; onRetry: () => Promise<void>; busy?: boolean; onClose?: () => void; onInspect?: (id:string)=>void }
const allowed:Priority[]=['critical','high','medium','low'];
const nullable=(value:string)=>value.trim()||null;

export function ReviewPanel({report,onAction,onRetry,busy=false,onClose,onInspect}:ReviewPanelProps) {
 const [editor,setEditor]=useState<'assessment'|'reject'|'location'|null>(null);
 const [formVersion,setFormVersion]=useState(report.version);
 const [priority,setPriority]=useState<Priority|'a-priority'>('a-priority');
 const [location,setLocation]=useState(''),[people,setPeople]=useState(''),[injuries,setInjuries]=useState(''),[resources,setResources]=useState(''),[reason,setReason]=useState('');
 const [latitude,setLatitude]=useState(''),[longitude,setLongitude]=useState('');
 const [error,setError]=useState<string|null>(null);
 const [drawer,setDrawer]=useState<'trace'|'audit'|null>(null),[audit,setAudit]=useState<AuditEvent[]|null>(null),[auditError,setAuditError]=useState<string|null>(null);
 const stale=editor!==null && formVersion!==report.version;
 const canConfirm=allowed.includes(report.priority)&&Boolean(report.assessment||report.extraction)&&report.verificationStatus==='needs_verification';
 const open=(type:'assessment'|'reject'|'location')=>{
  setEditor(type);setError(null);setFormVersion(report.version);setReason('');
  if(type==='assessment'){
   const source=report.assessment??report.extraction;
   setPriority(allowed.includes(report.priority)?report.priority:'a-priority');
   setLocation(source?.location??report.reportedLocation??'');setPeople(source?.people===null||source?.people===undefined?'':String(source.people));
   setInjuries(source?.injuries??'');setResources(source?.resources?.join(', ')??'');
   setReason(report.assessment?.reason??'');
  } else if(type==='location'){
   setLocation(report.verifiedLocation?.label??report.reportedLocation??report.extraction?.location??'');
   setLatitude(report.verifiedLocation?String(report.verifiedLocation.lat):'');setLongitude(report.verifiedLocation?String(report.verifiedLocation.lng):'');
  }
 };
 const perform=async(action:ReviewAction)=>{setError(null);try{await onAction(action);setEditor(null);}catch(cause){setError(errorMessage(cause));}};
 const saveAssessment=(event:FormEvent)=>{
  event.preventDefault();if(!allowed.includes(priority as Priority)||!reason.trim()||stale)return;
  const assessment:Assessment={priority:priority as Priority,location:nullable(location),people:people.trim()===''?null:Number(people),injuries:nullable(injuries),resources:resources.trim()?resources.split(',').map(value=>value.trim()).filter(Boolean):null,reason:reason.trim()};
  void perform({action:'edit',version:formVersion,assessment});
 };
 const openAudit=async()=>{
  setDrawer('audit');setAudit(null);setAuditError(null);
  try{const data=await api<{events:AuditEvent[]}>(`/reports/${encodeURIComponent(report.id)}/audit`);setAudit(data.events);}catch(cause){setAuditError(errorMessage(cause));}
 };
 const fields=(values:{location:string|null|undefined;people:number|null|undefined;injuries:string|null|undefined;resources:string[]|null|undefined})=><dl className="review-facts"><div className="wide"><dt>Location</dt><dd>{displayValue(values.location)}</dd></div><div><dt>People</dt><dd>{displayValue(values.people)}</dd></div><div><dt>Injuries</dt><dd>{displayValue(values.injuries)}</dd></div><div className="wide"><dt>Resources requested</dt><dd>{values.resources?.length?values.resources.join(', '):'Unknown'}</dd></div></dl>;
 return <>
  <section className="review-panel" aria-label="Operator review">
   <div className="review-top"><strong>A little context. A clear decision.</strong>{onClose&&<button type="button" className="close close-mobile" onClick={onClose} aria-label="Return to feed"><X aria-hidden="true"/></button>}</div>
   <div className="review-content">
    <div className="review-id mono">{report.id.slice(0,18)} · v{report.version}</div>
    <h3 className="review-title">{report.reportedLocation??report.extraction?.location??'A report needs a closer look.'}</h3>
    <span className={`priority priority-label ${report.priority}`}>{capitalise(report.priority)}</span>
    <span className={`review-state ${report.verificationStatus==='operator_reviewed'?'reviewed':''}`}>{reviewStatus(report)}{report.rejectionReason?` · ${report.rejectionReason}`:''}</span>
    <section className="review-section" aria-label="Original source"><h4>Original {report.sourceType==='video'?'caption':'message'}</h4><blockquote className="source-quote">{report.message||'No caption provided'}</blockquote><div className="source-label">Stored source · {new Date(report.createdAt).toLocaleString()}</div></section>
    <section className="review-section" aria-label="Source facts"><h4>Source facts</h4>{fields({location:report.reportedLocation??report.extraction?.location,people:report.extraction?.people,injuries:report.extraction?.injuries,resources:report.extraction?.resources})}<p className="review-note">Reported or extracted from the source. Missing facts stay Unknown.</p></section>
    <div className={`location-status ${report.verifiedLocation?'verified':''}`}><MapPin aria-hidden="true"/><span>{report.verifiedLocation?'Verified location recorded':'Location not verified'}</span><button type="button" className="location-verify-link" onClick={()=>open('location')}>Record verification</button></div>
    {report.verifiedLocation&&<p className="verified-coordinates">{report.verifiedLocation.label} · {report.verifiedLocation.lat}, {report.verifiedLocation.lng}</p>}
    {report.assessment&&<section className="review-section" aria-label="Operator assessment"><h4>Operator assessment</h4><div className="assessment-summary">{fields(report.assessment)}<p><strong>{capitalise(report.assessment.priority)}</strong> · {report.assessment.reason}</p></div></section>}
    <section className="review-section" aria-label="Priority explanation"><h4>{report.assessment?'Assessment reason':'Why this priority'}</h4><p className="reason-text">{report.assessment?.reason??report.reason}</p>{report.confidence!==null&&<p className="source-label">Model confidence · {Math.round(report.confidence*100)}% · Requires human judgment</p>}{report.flags.length>0&&<div className="flag-list">{report.flags.map(flag=><span key={flag}>{flag.replaceAll('_',' ')}</span>)}</div>}</section>
    {report.extraction?.evidence.length? <section className="review-section" aria-label="Source evidence"><h4>Evidence in the message</h4>{report.extraction.evidence.map((evidence,index)=><div key={`${evidence.field}-${index}`}><blockquote className="source-quote">“{evidence.quote}”</blockquote><div className="source-label">{capitalise(evidence.field)} · source quote</div></div>)}</section>:null}
    {report.extraction?.observations.length ? <section className="review-section" aria-label="Video observations"><h4>Video observations · Review required</h4>{report.extraction.observations.map((observation,index)=><p className="reason-text" key={index}>{observation.atSeconds}s · {observation.description}</p>)}</section>:null}
    {report.suggestions.length>0&&<section className="review-section" aria-label="Suggestions"><h4>Possible next step</h4>{report.suggestions.map((suggestion,index)=><div className="suggestion" key={index}><strong>{suggestion.team}</strong><p>{suggestion.rationale}</p><small>{suggestion.resources.join(', ')} · Availability unknown · No dispatch</small></div>)}</section>}
    {report.duplicateCandidateIds.length>0&&<section className="review-section" aria-label="Possible duplicates"><h4>Possible related reports</h4><div className="duplicate-list">{report.duplicateCandidateIds.map(id=><button type="button" key={id} onClick={()=>onInspect?.(id)} disabled={!onInspect}>Inspect {id.slice(0,18)} ↗</button>)}</div><p className="review-note">Candidates remain separate. Never add their people counts together.</p></section>}
    {report.groupId&&<p className="review-note">Operator-confirmed group · {report.groupId}</p>}
    {report.processingStatus==='failed'&&<div className="review-section"><p className="queue-help">{report.processingError??'Analysis did not complete.'} Manual assessment remains available.</p><button type="button" className="small-button" disabled={busy} onClick={()=>{setError(null);void onRetry().catch(cause=>setError(errorMessage(cause)));}}><RotateCcw aria-hidden="true"/>Retry analysis</button></div>}
    {editor&&<section className="review-section" aria-label={editor==='assessment'?'Edit operator assessment':editor==='reject'?'Rejection reason':'Location verification'}>
     {stale&&<p className="inline-info">This report changed while you were editing. Close this form and review the latest version before saving.</p>}
     {editor==='assessment'&&<form onSubmit={saveAssessment}><h4>Record your assessment</h4><p className="review-note">The original source stays intact. Leave absent facts blank.</p><label className="field">Assessment priority<select value={priority} onChange={event=>setPriority(event.target.value as Priority)} required><option value="a-priority" disabled>Choose a priority</option>{allowed.map(value=><option key={value} value={value}>{capitalise(value)}</option>)}</select></label><label className="field">Location assessment<input value={location} onChange={event=>setLocation(event.target.value)} maxLength={160} placeholder="Unknown"/></label><div className="field-row"><label className="field">People assessment<input type="number" min="0" step="1" value={people} onChange={event=>setPeople(event.target.value)} placeholder="Unknown"/></label><label className="field">Injury assessment<input value={injuries} onChange={event=>setInjuries(event.target.value)} maxLength={300} placeholder="Unknown"/></label></div><label className="field">Resource assessment<input value={resources} onChange={event=>setResources(event.target.value)} maxLength={400} placeholder="Unknown · comma-separated"/></label><label className="field">Assessment reason<textarea value={reason} onChange={event=>setReason(event.target.value)} required maxLength={500} placeholder="Explain the evidence behind your judgment"/></label><div className="review-form-actions"><button className="secondary" type="button" onClick={()=>setEditor(null)}>Cancel</button><button className="primary" type="submit" disabled={busy||!allowed.includes(priority as Priority)||!reason.trim()||stale}>Save assessment</button></div></form>}
     {editor==='reject'&&<form onSubmit={event=>{event.preventDefault();if(reason.trim()&&!stale)void perform({action:'reject',version:formVersion,reason:reason.trim()});}}><h4>Reject from triage</h4><label className="field">Reason for rejection<textarea value={reason} onChange={event=>setReason(event.target.value)} maxLength={400} required/></label><div className="review-form-actions"><button className="secondary" type="button" onClick={()=>setEditor(null)}>Cancel</button><button className="primary" type="submit" disabled={busy||!reason.trim()||stale}>Confirm rejection</button></div><p className="review-note">The source and history are kept. Rejection can be undone.</p></form>}
     {editor==='location'&&<form onSubmit={event=>{event.preventDefault();if(location.trim()&&latitude!==''&&longitude!==''&&!stale)void perform({action:'verify_location',version:formVersion,location:{label:location.trim(),lat:Number(latitude),lng:Number(longitude)}});}}><h4>Record a verified location</h4><p className="review-note">Only record coordinates independently checked by an operator. Triage confirmation does not verify a location.</p><label className="field">Verified place label<input required value={location} maxLength={160} onChange={event=>setLocation(event.target.value)}/></label><div className="field-row"><label className="field">Latitude<input required type="number" min="-90" max="90" step="any" value={latitude} onChange={event=>setLatitude(event.target.value)}/></label><label className="field">Longitude<input required type="number" min="-180" max="180" step="any" value={longitude} onChange={event=>setLongitude(event.target.value)}/></label></div><div className="review-form-actions"><button type="button" className="secondary" onClick={()=>setEditor(null)}>Cancel</button><button className="primary" type="submit" disabled={busy||!location.trim()||latitude===''||longitude===''||stale}>Record verified location</button></div></form>}
    </section>}
    {error&&<div className="inline-error" role="alert"><AlertCircle aria-hidden="true"/>{error}</div>}
    <div className="panel-tools"><button type="button" onClick={()=>setDrawer('trace')}><ClipboardList aria-hidden="true"/>Analysis trace</button><button type="button" onClick={()=>void openAudit()}><FileClock aria-hidden="true"/>Review history</button></div>
    <p className="review-note">Confirm records operator review. Location verification remains separate. No assistance is dispatched.</p>
   </div>
   <div className="review-footer">{report.verificationStatus==='rejected'?<button type="button" className="primary" disabled={busy} onClick={()=>void perform({action:'undo',version:report.version})}><RotateCcw aria-hidden="true"/>Undo rejection</button>:<><button type="button" className="primary" disabled={busy||!canConfirm} onClick={()=>void perform({action:'confirm',version:report.version})}>{busy?<LoaderCircle className="spin" aria-hidden="true"/>:<Check aria-hidden="true"/>}{report.verificationStatus==='operator_reviewed'?'Reviewed':'Confirm triage'}</button><button type="button" className="secondary" aria-label="Edit assessment" disabled={busy} onClick={()=>open('assessment')}><Pencil aria-hidden="true"/>Edit</button><button type="button" className="secondary danger" aria-label="Reject report" disabled={busy} onClick={()=>open('reject')}>Reject</button></>}</div>
  </section>
  {drawer&&<Modal title={drawer==='trace'?'Analysis trace':'Review history'} onClose={()=>setDrawer(null)}><div className="dialog-body">{drawer==='trace'?<><p>Recorded stages for this source. Policy checks and model calls are shown separately.</p>{report.trace.length?<div className="trace-list">{report.trace.map((stage,index)=><div className="trace-step" key={index}><div className="trace-meta"><strong>{stage.stage}</strong><span className={`trace-status ${stage.status}`}>{capitalise(stage.status)}</span></div><div className="trace-meta">{stage.version} · {stage.mode==='model'?'Model':'Policy'}{stage.durationMs!==undefined?` · ${stage.durationMs}ms`:''}</div><p>{stage.detail}</p></div>)}</div>:<p className="inline-info">No analysis trace yet. Manual assessment is available.</p>}<p className="notice-caption">Model · {report.model??'Not run'}</p></>:auditError?<div className="inline-error" role="alert">{auditError}</div>:audit===null?<p className="queue-help">Loading history…</p>:audit.length?<ol className="audit-list">{audit.map(event=><li key={event.id}><strong>{event.action.replaceAll('_',' ')}</strong><time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>{Object.keys(event.detail).length>0&&<p>{Object.entries(event.detail).map(([key,value])=>`${capitalise(key)}: ${typeof value==='object'?JSON.stringify(value):String(value)}`).join(' · ')}</p>}</li>)}</ol>:<p className="inline-info">No recorded actions yet.</p>}</div></Modal>}
 </>;
}
