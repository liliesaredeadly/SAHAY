'use client';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect,useState} from 'react';
import {ArrowLeft,LoaderCircle} from 'lucide-react';
import {canReview} from '../types/domain';
import {errorMessage} from '../hooks/api';
import {useWorkspace} from './workspace-provider';
import {IncidentDetail} from './incident-detail';
import {DuplicateReview} from './duplicate-review';
import {Button} from './ui/button';
export function DetailPage({id}:{id:string}){
 const router=useRouter(),workspace=useWorkspace();
 const incidents=[...workspace.incidents,...workspace.pending];
 const incident=incidents.find(item=>item.id===id);
 const [fetching,setFetching]=useState(false),[error,setError]=useState<string|null>(null);
 const [duplicate,setDuplicate]=useState<{sourceId:string;candidateId:string}|null>(null);
 const duplicateSource=duplicate&&incidents.find(item=>item.id===duplicate.sourceId);
 const duplicateCandidate=duplicate&&incidents.find(item=>item.id===duplicate.candidateId);
 const canCompare=canReview(workspace.profile.role)&&!incident?.canonicalIncidentId;
 useEffect(()=>{workspace.watchIncident(id);return()=>workspace.watchIncident(null);},[id,workspace.watchIncident]);
 useEffect(()=>{if(workspace.loading)return;setFetching(true);void workspace.loadIncident(id).then(returned=>{if(returned.id!==id)router.replace(`/incidents/${returned.id}`);}).catch(cause=>setError(cause instanceof Error?cause.message:'Incident unavailable.')).finally(()=>setFetching(false));},[id,workspace.loading,workspace.loadIncident]);
 async function compareDuplicate(candidateId:string){
  if(!incident||!canCompare)return;
  try{
   const candidate=await workspace.loadIncident(candidateId);
   setDuplicate({sourceId:incident.id,candidateId:candidate.id});
  }catch(cause){workspace.notify(errorMessage(cause));}
 }
 return <><div className="page-heading"><div><div className="eyebrow">SOURCE TO HUMAN DECISION</div><h1>Incident review</h1><p>Keep the original evidence close to every decision.</p></div><Button asChild variant="outline" size="sm"><Link href="/dashboard"><ArrowLeft aria-hidden="true"/>Back to feed</Link></Button></div>{workspace.loading||fetching?<div className="loading-state"><LoaderCircle className="spin"/>Opening source…</div>:incident?<div className="detail-full"><IncidentDetail privateSources incident={incident} profile={workspace.profile} busy={workspace.busy} demo={workspace.demo} onAction={(action,changes,notes)=>workspace.act(id,action,changes,notes)} onNeed={workspace.updateNeed} onAudit={()=>workspace.getAudit(id)} onAuditPage={cursor=>workspace.getAuditPage(id,cursor)} onDuplicate={canCompare?candidateId=>void compareDuplicate(candidateId):undefined}/></div>:<div className="empty-state"><strong>Incident unavailable.</strong><p>{error??'It may not belong to your workspace. Refresh or return to the feed.'}</p><Button onClick={()=>void workspace.loadIncident(id).then(returned=>{if(returned.id!==id)router.replace(`/incidents/${returned.id}`);}).catch(cause=>workspace.notify(String(cause)))}>Refresh incident</Button></div>}
 {canReview(workspace.profile.role)&&duplicateSource?.id===id&&!duplicateSource.canonicalIncidentId&&duplicateCandidate&&<DuplicateReview
  key={[duplicateSource.id,duplicateSource.version,duplicateCandidate.id,duplicateCandidate.version].join('/')}
  source={duplicateSource} candidate={duplicateCandidate} onClose={()=>setDuplicate(null)}/>}
 </>;
}
