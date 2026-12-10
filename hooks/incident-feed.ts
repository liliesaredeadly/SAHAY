import type {Incident, NeedStatus, Severity, Urgency} from '../types/domain';
export interface IncidentFeed {items:Incident[];pending:Incident[];initialized:boolean}
export function queueRank(incident: {severity: Severity|null; needs: ReadonlyArray<{status?: NeedStatus; urgency: Urgency|null}>}): number {
  const openNeeds = (incident.needs ?? []).filter(need => need.status !== 'RESOLVED');
  return Math.min(urgencyRank(incident.severity), ...openNeeds.map(need => urgencyRank(need.urgency)));
}
export function sortIncidents(items: Incident[]): Incident[] {
  return [...items].sort((a, b) => queueRank(a) - queueRank(b) ||
    (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id));
}
export function mergeIncidents(state:IncidentFeed,incoming:Incident[]):IncidentFeed{
 if(!state.initialized)return {items:sortIncidents(incoming),pending:[],initialized:true};
 const byId=new Map(incoming.map(incident=>[incident.id,incident]));
 const known=new Set([...state.items,...state.pending].map(incident=>incident.id));
 const update=(incident:Incident)=>{const next=byId.get(incident.id);return next&&next.version>=incident.version?next:incident;};
 return {items:state.items.map(update),pending:[...state.pending.map(update),...incoming.filter(incident=>!known.has(incident.id))],initialized:true};
}
export function urgencyRank(value:string|null|undefined):number{return value===null||value===undefined?5:Number(value.slice(1));}
