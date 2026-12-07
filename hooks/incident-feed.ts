import type {Incident} from '../types/domain';
export interface IncidentFeed {items:Incident[];pending:Incident[];initialized:boolean}
export function sortIncidents(items:Incident[]):Incident[]{const rank=(incident:Incident)=>Math.min(urgencyRank(incident.severity),...(incident.needs??[]).filter(need=>need.status!=='RESOLVED').map(need=>urgencyRank(need.urgency)),5);return [...items].sort((a,b)=>rank(a)-rank(b)||(a.createdAt??'').localeCompare(b.createdAt??'')||a.id.localeCompare(b.id));}
export function mergeIncidents(state:IncidentFeed,incoming:Incident[]):IncidentFeed{
 if(!state.initialized)return {items:sortIncidents(incoming),pending:[],initialized:true};
 const byId=new Map(incoming.map(incident=>[incident.id,incident]));
 const known=new Set([...state.items,...state.pending].map(incident=>incident.id));
 const update=(incident:Incident)=>{const next=byId.get(incident.id);return next&&next.version>=incident.version?next:incident;};
 return {items:state.items.map(update),pending:[...state.pending.map(update),...incoming.filter(incident=>!known.has(incident.id))],initialized:true};
}
export function urgencyRank(value:string|null|undefined):number{return value===null||value===undefined?5:Number(value.slice(1));}
