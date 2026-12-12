import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Incident,AuditEntry} from '../../types/domain';
import {z} from 'zod';
import {decodeQueueCursor,encodeQueueCursor} from './queue';
import {queueQuerySchema,type QueueQuery} from './query';
import {dbError} from '../../lib/security/http';
import {mapIncident, incidentSelection as selection} from './incident-mapper';
import {bytePrefix} from './payload';
import type {ExportIncident} from './export';
async function includeLinkedSources(db:SupabaseClient,incidents:Incident[]){
 if(!incidents.length)return incidents;
 const {data,error}=await db.rpc('review_linked_source_heads',{p_ids:incidents.map(i=>i.id)});dbError(error);
 const heads=(data??[]) as Array<{canonical_id:string;source_ids:string[];has_more:boolean}>,ids=heads.flatMap(h=>h.source_ids),children=new Map<string,Incident>();
 for(let offset=0;offset<ids.length;offset+=100){const {data:rows,error:failure}=await db.from('incidents').select(selection).in('id',ids.slice(offset,offset+100)).limit(100);dbError(failure);for(const row of rows??[])children.set(row.id,mapIncident(row));}
 for(const incident of incidents){const head=heads.find(h=>h.canonical_id===incident.id);if(!head)continue;for(const id of head.source_ids){const child=children.get(id);if(child){incident.reports.push(...child.reports);incident.evidence.push(...child.evidence);incident.flags=[...new Set([...incident.flags,'linked_duplicate_sources'])];}}incident.linkedSourcesNextCursor=head.has_more?head.source_ids.at(-1)??null:null;}
 return incidents;
}
export async function hydrateIncidents(db:SupabaseClient,ids:string[],linked=true){
 if(!ids.length)return [];
 const {data,error}=await db.from('incidents').select(selection).in('id',ids).limit(100);dbError(error);
 const rows=new Map((data??[]).map(row=>[row.id,row]));
 const incidents=ids.flatMap(id=>rows.has(id)?[mapIncident(rows.get(id)!)]:[]);return linked?includeLinkedSources(db,incidents):incidents;
}
async function queueRows(db:SupabaseClient,cursor?:string|null,filter:string|null|QueueQuery=null,ids?:string[]){
 const query=queueQuerySchema.parse(typeof filter==='string'?{filter}:filter??{});
 const {data,error}=await db.rpc('review_queue_ids',{p_query:query,p_cursor:cursor?decodeQueueCursor(cursor):null,p_limit:101,p_ids:ids??null});dbError(error);
 return {rows:(data??[]).slice(0,100) as Array<{id:string}>,hasMore:(data?.length??0)>100};
}
export async function listIncidents(db:SupabaseClient,cursor?:string|null,_includeChildren=false,filter:string|null|QueueQuery=null,ids?:string[],linked=true){
 const {rows,hasMore}=await queueRows(db,cursor,filter,ids),incidents=await hydrateIncidents(db,rows.map(row=>row.id),linked),byId=new Map(incidents.map(incident=>[incident.id,incident]));
 // ID refreshes must return every requested available incident. They use the
 // response stream if large; cursor-driven feed reads can take smaller pages.
 const consumed=ids?rows:bytePrefix(rows,row=>byId.get(row.id)),last=consumed.at(-1);
 return {incidents:consumed.flatMap(row=>byId.has(row.id)?[byId.get(row.id)!]:[]),nextCursor:(hasMore||consumed.length<rows.length)&&last?encodeQueueCursor(last):null};
}
export async function listExportIncidents(db:SupabaseClient,cursor:string|null,query:QueueQuery){
 const {rows,hasMore}=await queueRows(db,cursor,query);
 if(!rows.length)return {incidents:[] as ExportIncident[],nextCursor:null};
 // CSV only needs these fields. Do not load source text, evidence, translations
 // or media just to export the already-authorized summary columns.
 const {data,error}=await db.from('incidents').select('id,title,severity,status,verification_status,created_at,updated_at,humanitarian_needs(domain,status)').in('id',rows.map(row=>row.id)).limit(100);dbError(error);
 const byId=new Map((data??[]).map(row=>[row.id,row]));
 const incidents=rows.flatMap(row=>{const item=byId.get(row.id);return item?[{id:item.id,title:item.title,severity:item.severity,status:item.status,verificationStatus:item.verification_status,createdAt:item.created_at,updatedAt:item.updated_at,needs:(item.humanitarian_needs??[]).map((need:{domain:ExportIncident['needs'][number]['domain'];status:ExportIncident['needs'][number]['status']})=>({domain:need.domain,status:need.status}))}] as ExportIncident[]:[];});
 const consumed=bytePrefix(rows,row=>incidents.find(incident=>incident.id===row.id)),last=consumed.at(-1),included=new Set(consumed.map(row=>row.id));
 return {incidents:incidents.filter(incident=>included.has(incident.id)),nextCursor:(hasMore||consumed.length<rows.length)&&last?encodeQueueCursor(last):null};
}
export async function getIncident(db:SupabaseClient,id:string){const {data,error}=await db.from('incidents').select(selection).eq('id',id).maybeSingle();dbError(error);if(!data)return null;if(data.canonical_incident_id){const {data:canonical,error:linkedError}=await db.from('incidents').select(selection).eq('id',data.canonical_incident_id).maybeSingle();dbError(linkedError);if(canonical)return (await includeLinkedSources(db,[mapIncident(canonical)]))[0];}return (await includeLinkedSources(db,[mapIncident(data)]))[0];}
const auditCursorSchema=z.object({id:z.uuid(),created_at:z.iso.datetime({offset:true})}).strict();
interface AuditRow {id:string;incident_id:string|null;actor_id:string|null;actor_role:AuditEntry['actorRole'];action:string;notes:string|null;detail:Record<string,unknown>|null;created_at:string;}
function decodeAuditCursor(cursor?:string|null){
 if(!cursor)return null;
 try{z.string().max(500).regex(/^[\w-]+$/).parse(cursor);return auditCursorSchema.parse(JSON.parse(Buffer.from(cursor,'base64url').toString('utf8')));}catch{throw new z.ZodError([{code:'custom',path:['cursor'],message:'Invalid audit cursor.'}]);}
}
function safeAuditDetail(detail:Record<string,unknown>|null){
 const safe:Record<string,unknown>={};
 const statuses=['active','resolved','rejected','OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLUTION_PENDING','RESOLVED'];
 const verification=['needs_verification','confirmed','rejected'],severity=['S0','S1','S2','S3','S4'],urgency=['U0','U1','U2','U3','U4'];
 const enums:Record<string,string[]>={status:statuses,previous_status:statuses,verification_status:verification,previous_verification_status:verification,severity,previous_severity:severity,urgency,previous_urgency:urgency};
 const technicalFields=['status','verification_status','severity','affected_people','title','reported_location','injuries','explanation','location_verified','disaster_domain','urgency','domain'];
 for(const [key,value] of Object.entries(detail??{})){
  if(['quantity','capacity','reserved','previous_capacity','previous_reserved','rows'].includes(key)&&typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=1000000)safe[key]=value;
  if(['version','previous_version'].includes(key)&&(value===null||typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=2147483647))safe[key]=value;
  if(['affected_people','previous_affected_people'].includes(key)&&(value===null||typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=1000000))safe[key]=value;
  if(Object.hasOwn(enums,key)&&(value===null||typeof value==='string'&&enums[key].includes(value)))safe[key]=value;
  if(key==='changed_fields'&&Array.isArray(value)&&value.length<=technicalFields.length&&value.every(field=>typeof field==='string'&&technicalFields.includes(field)))safe[key]=[...new Set(value)];
  if(['resource_created','searched','verified'].includes(key)&&typeof value==='boolean')safe[key]=value;
  if(['need_id','canonical_id','resource_id'].includes(key)&&typeof value==='string'&&z.uuid().safeParse(value).success)safe[key]=value;
  if(['from','to'].includes(key)&&typeof value==='string'&&(statuses.includes(value)||z.iso.date().safeParse(value).success))safe[key]=value;
  if(key==='filter'&&['all','critical','verification','unassessed'].includes(String(value)))safe[key]=value;
  if(['need','laneNeed','need_domain'].includes(key)&&typeof value==='string'&&/^(food_water|rescue_evacuation|medical|life_safety|shelter|missing_persons|vulnerable_population|utilities|sanitation|other)$/.test(value))safe[key]=value;
  if(['thresholds','previous_thresholds'].includes(key)&&value&&typeof value==='object'&&!Array.isArray(value)){safe[key]=Object.fromEntries(Object.entries(value).filter(([name,minutes])=>/^(S[0-4]|unknown)$/.test(name)&&typeof minutes==='number'&&Number.isInteger(minutes)&&minutes>=1&&minutes<=10080));}
 }
 return safe;
}
function mappedAuditPage(data:AuditRow[]):import('../../types/domain').AuditPage{
 const rows=data.slice(0,100),last=rows.at(-1);
 return {nextCursor:data.length>100&&last?Buffer.from(JSON.stringify({id:last.id,created_at:last.created_at})).toString('base64url'):null,entries:rows.map(row=>({
  id:row.id,incidentId:row.incident_id,actorId:row.actor_id,actorRole:row.actor_role,action:row.action,notes:row.notes,
  resource:typeof row.detail?.resource==='string'?row.detail.resource:undefined,quantity:typeof row.detail?.quantity==='number'?row.detail.quantity:undefined,unit:typeof row.detail?.unit==='string'?row.detail.unit:undefined,createdAt:row.created_at,detail:safeAuditDetail(row.detail),
 }))};
}
export async function auditEntries(db:SupabaseClient,id:string,cursor?:string|null){
 const before=decodeAuditCursor(cursor),{data,error}=await db.rpc('review_audit_page',{p_incident_id:id,p_before_at:before?.created_at??null,p_before_id:before?.id??null,p_limit:101});dbError(error);return mappedAuditPage(data??[]);
}
export async function operationsAuditEntries(db:SupabaseClient,resourceId:string|null,scope:'resources'|'settings',cursor?:string|null){
 const before=decodeAuditCursor(cursor),{data,error}=await db.rpc('review_operations_audit_page',{p_resource_id:resourceId,p_scope:scope,p_before_at:before?.created_at??null,p_before_id:before?.id??null,p_limit:101});dbError(error);return mappedAuditPage(data??[]);
}

export async function linkedSourcePage(db:SupabaseClient,id:string,cursor:string|null){
 const {data:source,error:failure}=await db.from('incidents').select('canonical_incident_id').eq('id',id).maybeSingle();dbError(failure);
 if(!source)return null;
 const {data,error}=await db.rpc('review_linked_source_page',{p_incident_id:source.canonical_incident_id??id,p_after:cursor,p_limit:21});dbError(error);
 const rows=(data??[]).slice(0,20) as Array<{id:string}>,incidents=await hydrateIncidents(db,rows.map(row=>row.id),false),byId=new Map(incidents.map(incident=>[incident.id,incident]));
 const consumed=bytePrefix(rows,row=>{const incident=byId.get(row.id);return incident?{reports:incident.reports,evidence:incident.evidence}:undefined;}),included=consumed.flatMap(row=>byId.has(row.id)?[byId.get(row.id)!]:[]);
 return {reports:included.flatMap(i=>i.reports),evidence:included.flatMap(i=>i.evidence),nextCursor:((data?.length??0)>20||consumed.length<rows.length)?consumed.at(-1)?.id??null:null};
}
