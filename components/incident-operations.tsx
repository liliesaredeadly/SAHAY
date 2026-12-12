'use client';
import Link from 'next/link';
import {useEffect,useRef,useState, type FormEvent} from 'react';
import type {Incident} from '../types/domain';
import {incidentLifecycle} from '../domains/review/lifecycle';
import type {ResourcePlan} from '../domains/review/resources';
import {request,errorMessage} from '../hooks/api';
import {formatTimestamp} from '../lib/dates';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Modal} from './modal';
import {needNames} from './domain-format';
import type {DetailProps} from './incident-detail';

const actionLabels = {
  approve_resource: 'Approve reservation', release_resource: 'Release reservation',
  escalate: 'Escalate incident', start_response: 'Record work in progress',
};
type Decision = {action:keyof typeof actionLabels;version:number;needId?:string;resourceId?:string;reservationId?:string;label?:string};

export function IncidentOperations({incident,onAction,busy}:{incident:Incident;onAction:DetailProps['onAction'];busy:boolean}) {
  const generation=useRef(0);
  const [planPage,setPlanPage]=useState(0),[paging,setPaging]=useState(false);
  const [show,setShow] = useState(false), [refresh,setRefresh] = useState(0);
  const [plan,setPlan] = useState<ResourcePlan|null>(null), [error,setError] = useState(''), [decisionError,setDecisionError] = useState('');
  const [needId,setNeedId] = useState(''), [resourceId,setResourceId] = useState('');
  const [decision,setDecision] = useState<Decision|null>(null), [notes,setNotes] = useState(''), [quantity,setQuantity] = useState('1'), [saving,setSaving] = useState(false);
  useEffect(() => {
    if (!show) return;
    const controller = new AbortController(),current=++generation.current;
    setPlanPage(0);setPaging(false);setPlan(null); setError('');
    request<ResourcePlan>(`/api/operational/resources?incident=${encodeURIComponent(incident.id)}`,{signal:controller.signal})
      .then(value => {if(!controller.signal.aborted&&current===generation.current) setPlan(value);})
      .catch(cause => {if(!controller.signal.aborted) setError(errorMessage(cause));});
    return () => {controller.abort();generation.current++;};
  },[show,incident.id,incident.version,refresh]);

  async function moreAvailability(){if(paging||!plan?.hasMore)return;const current=generation.current;setPaging(true);setError('');try{const next=await request<ResourcePlan>(`/api/operational/resources?incident=${encodeURIComponent(incident.id)}&page=${planPage+1}`);if(current!==generation.current)return;setPlan(previous=>previous?{resources:[...new Map([...previous.resources,...next.resources].map(r=>[r.id,r])).values()],reservations:[...new Map([...previous.reservations,...next.reservations].map(r=>[r.id,r])).values()],hasMore:next.hasMore}:next);setPlanPage(n=>n+1);}catch(cause){if(current===generation.current)setError(errorMessage(cause));}finally{if(current===generation.current)setPaging(false);}}

  const needs = incident.needs.filter(need => need.status!=='RESOLVED');
  const need = needs.find(need => need.id===needId) ?? needs[0];
  const suggested = new Set(incident.suggestions.filter(s => s.needDomain===need?.domain).map(s=>s.resource.toLowerCase()));
  const candidates = (plan?.resources??[]).filter(r=>r.need_domain===need?.domain).sort((a,b)=>
    Number(b.available>0)-Number(a.available>0) || Number(suggested.has(b.name.toLowerCase()))-Number(suggested.has(a.name.toLowerCase())));
  const resource = candidates.find(r=>r.id===resourceId) ?? candidates[0];
  const active = incident.status==='active', verified = incident.verificationStatus==='confirmed';
  const lifecycle = incident.lifecycle ?? incidentLifecycle(incident);
  const held = plan?.reservations.some(r=>r.need_id===need?.id && r.resource_id===resource?.id);
  const available = plan?.resources.find(r=>r.id===decision?.resourceId)?.available;
  const quantityAllowed = decision?.action!=='approve_resource' ||
    (available!==undefined && Number.isInteger(Number(quantity)) && Number(quantity)>0 && Number(quantity)<=available);
  const open = (value: Omit<Decision,'version'>) => {
    setDecision({...value,version:incident.version}); setDecisionError(''); setNotes(''); setQuantity('1');
  };
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (!decision || decision.version!==incident.version || notes.trim().length<3 || !quantityAllowed || saving || busy) return;
    const {action} = decision;
    const changes = action==='approve_resource' ? {needId:decision.needId,resourceId:decision.resourceId,quantity:Number(quantity)}
      : action==='release_resource' ? {reservationId:decision.reservationId} : undefined;
    setSaving(true); setDecisionError('');
    try {
      await onAction(action,changes,notes.trim());
      setDecision(null); setRefresh(value=>value+1);
    } catch(cause) {
      setDecisionError(errorMessage(cause)); setRefresh(value=>value+1);
    } finally {setSaving(false);}
  }
  if (!active) return null;
  return <section className="detail-section" aria-label="Response coordination">
    <h4>Response coordination</h4>
    {incident.escalatedAt&&<p>Escalated {formatTimestamp(incident.escalatedAt)}</p>}
    <div className="detail-tools">
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>open({action:'escalate'})}>Escalate incident</Button>
      {lifecycle==='assigned'&&<Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>open({action:'start_response'})}>Record work in progress</Button>}
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>{setShow(true);setRefresh(value=>value+1);}}>{show?'Refresh availability':'Check resource availability'}</Button>
    </div>
    {show&&<div>
      {error&&<p role="alert">{error}</p>}
      {!error&&!plan&&<p role="status">Checking recorded inventory…</p>}
      {plan&&<>
        {plan.reservations.length>0&&<><h5>Approved reservations</h5>{plan.reservations.map(hold=><div className="resource-suggestion" key={hold.id}>
          <strong>{hold.name} · {hold.quantity} {hold.unit}</strong>
          <p>{incident.needs.find(n=>n.id===hold.need_id)?.title} · Approved {formatTimestamp(hold.approved_at)}</p>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>open({action:'release_resource',reservationId:hold.id,label:hold.name})}>Release {hold.name}</Button>
        </div>)}</>}
        {need?<><label className="field-label">Need to support<select className="select-input" value={need.id} onChange={e=>{setNeedId(e.target.value);setResourceId('');}}>
          {needs.map(n=><option key={n.id} value={n.id}>{n.title}</option>)}</select></label>
          {resource?<><label className="field-label">Matching inventory<select className="select-input" value={resource.id} onChange={e=>setResourceId(e.target.value)}>
            {candidates.map(r=><option key={r.id} value={r.id}>{r.name} · {r.base} · {r.available} {r.unit} available</option>)}</select></label>
            <p className="detail-note">{suggested.has(resource.name.toLowerCase())?'Matches the suggested resource type':'Matched by recorded capability'} · {needNames[resource.need_domain]} · {resource.kind}. Capacity checked {formatTimestamp(resource.checked_at)}.</p>
            <Button type="button" size="sm" variant="outline" disabled={busy||!verified||resource.available<1||held}
              onClick={()=>open({action:'approve_resource',needId:need.id,resourceId:resource.id,label:resource.name+' · '+resource.base+' · '+resource.unit})}>Review reservation</Button>
            {!verified&&<p className="detail-note">Confirm the incident assessment to approve a reservation.</p>}
          </>:<p>{plan.hasMore?'No matching inventory is loaded yet. Load more availability pages.':`No inventory is recorded for ${needNames[need.domain].toLowerCase()}.`}</p>}
        </>:<p>Record an unresolved humanitarian need to match inventory.</p>}
        <p className="detail-note">Approval holds planning capacity. An operator coordinates any physical deployment separately.</p>
        {plan.hasMore&&<Button type="button" variant="outline" disabled={paging} onClick={()=>void moreAvailability()}>{paging?'Loading availability…':'Load more availability'}</Button>}
        <p className="detail-note">{plan.hasMore?'More matching inventory or reservations are available.':'All matching inventory and reservations from this check are loaded.'} Refresh availability after other operators make changes.</p>
        <Link href="/resources">Manage resource inventory</Link>
      </>}
    </div>}
    {decision&&<Modal title={actionLabels[decision.action]} onClose={()=>{if(!saving)setDecision(null);}}>
      <form onSubmit={submit}><div className="modal-content">
        {decision.label&&<p>{decision.label}</p>}
        {decision.action==='approve_resource'&&<label className="field-label">Quantity to reserve · {available===undefined?'checking capacity':available+' available'}
          <Input type="number" min={1} max={available} step={1} value={quantity} required onChange={e=>setQuantity(e.target.value)}/></label>}
        <label className="field-label">Decision notes<textarea required minLength={3} maxLength={2000} className="text-area" value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        {decisionError&&<p role="alert">{decisionError}</p>}
        {decision.version!==incident.version&&<p role="alert">The incident changed. Close this form and review the latest details.</p>}
      </div><div className="modal-footer"><Button type="button" variant="outline" disabled={saving} onClick={()=>setDecision(null)}>Cancel</Button>
        <Button type="submit" disabled={saving||busy||!quantityAllowed||notes.trim().length<3||decision.version!==incident.version}>{actionLabels[decision.action]}</Button>
      </div></form>
    </Modal>}
  </section>;
}
