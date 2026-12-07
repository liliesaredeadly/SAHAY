import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Incident,AuditEntry} from '../types/domain';
import {decodeQueueCursor,encodeQueueCursor,queueContinuation} from '../lib/validation/queue';
import {dbError} from '../lib/security/http';
import {mapIncident} from './incident-mapper';
const selection='*,original_reports(*,media_assets(*)),humanitarian_needs(*),resource_suggestions(*)';
async function includeLinkedSources(db:SupabaseClient,incidents:Incident[]){if(!incidents.length)return incidents;const {data,error}=await db.from('incidents').select(selection).in('canonical_incident_id',incidents.map(i=>i.id)).limit(1000);dbError(error);for(const row of data??[]){const canonical=incidents.find(i=>i.id===row.canonical_incident_id);if(canonical){const child=mapIncident(row);canonical.reports.push(...child.reports);canonical.evidence.push(...child.evidence);canonical.flags=[...new Set([...canonical.flags,'linked_duplicate_sources'])];}}return incidents;}
export async function listIncidents(db:SupabaseClient,cursor?:string|null,includeChildren=false,filter:string|null=null){
 let query=db.from('incidents').select(selection).order('status',{ascending:true}).order('queue_rank',{ascending:true}).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100);
 if(!includeChildren)query=query.is('canonical_incident_id',null);
 if(filter==='unassessed')query=query.eq('status','active').is('severity',null);
 if(filter==='critical')query=query.eq('status','active').lte('queue_rank',1);
 if(filter==='verification')query=query.eq('status','active').eq('verification_status','needs_verification');
 if(cursor)query=query.or(queueContinuation(decodeQueueCursor(cursor)));
 const {data,error}=await query;dbError(error);const last=data?.at(-1);
 return {incidents:await includeLinkedSources(db,(data??[]).map(mapIncident)),nextCursor:data?.length===100&&last?encodeQueueCursor({id:last.id,status:last.status,queue_rank:last.queue_rank,created_at:last.created_at}):null};
}
export async function getIncident(db:SupabaseClient,id:string){const {data,error}=await db.from('incidents').select(selection).eq('id',id).maybeSingle();dbError(error);if(!data)return null;if(data.canonical_incident_id){const {data:canonical,error:linkedError}=await db.from('incidents').select(selection).eq('id',data.canonical_incident_id).maybeSingle();dbError(linkedError);if(canonical)return (await includeLinkedSources(db,[mapIncident(canonical)]))[0];}return (await includeLinkedSources(db,[mapIncident(data)]))[0];}
export async function auditEntries(db:SupabaseClient,id:string):Promise<AuditEntry[]>{const {data:links,error:linkError}=await db.from('duplicate_links').select('incident_id').eq('canonical_id',id);dbError(linkError);const {data,error}=await db.from('incident_audit_logs').select('id,incident_id,actor_id,action,notes,created_at').in('incident_id',[id,...(links??[]).map(l=>l.incident_id)]).order('created_at',{ascending:false}).limit(100);dbError(error);return (data??[]).map(r=>({id:r.id,incidentId:r.incident_id,actorId:r.actor_id,action:r.action,notes:r.notes,createdAt:r.created_at}));}
