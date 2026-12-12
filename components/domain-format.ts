import type {Incident,NeedDomain,NeedStatus,Severity,Urgency} from '../types/domain';
export const humanise=(value:string)=>value.replaceAll('_',' ').replace(/\b\w/g,letter=>letter.toUpperCase());
export const unknown=(value:string|number|null|undefined)=>value===null||value===undefined||value===''?'Unknown':String(value);
export const urgencyNames:Record<Urgency,string>={U0:'Immediate danger',U1:'Critical',U2:'Urgent',U3:'Moderate',U4:'Low'};
export const severityNames:Record<Severity,string>={S0:'Extreme',S1:'Critical',S2:'Urgent',S3:'Moderate',S4:'Low'};
export const needNames:Record<NeedDomain,string>={food_water:'Food & water',rescue_evacuation:'Rescue & evacuation',medical:'Medical',life_safety:'Life safety',shelter:'Shelter',missing_persons:'Missing persons',vulnerable_population:'Vulnerable people',utilities:'Utilities',sanitation:'Sanitation',other:'Other'};
export const needStatuses:NeedStatus[]=['OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLUTION_PENDING','RESOLVED'];
export const statusNames:Record<NeedStatus,string>={OPEN:'Open',ACKNOWLEDGED:'Acknowledged',IN_PROGRESS:'In progress',RESOLUTION_PENDING:'Resolution pending',RESOLVED:'Resolved'};
export const urgencyText=(value:Urgency|null)=>value?`${value} · ${urgencyNames[value]}`:'Unassessed';
export const severityText=(value:Severity|null)=>value?`${value} · ${severityNames[value]}`:'Unassessed';
export const priorityClass=(value:Urgency|Severity|null)=>value===null?'unassessed':Number(value.slice(1))<=1?'critical':value.endsWith('2')?'urgent':value.endsWith('3')?'moderate':'low';
const queuePriorityNames=['Critical · Immediate danger','Critical','High','Medium','Low','Unassessed'];
export const queuePriorityLabel=(rank:number)=>queuePriorityNames[rank]??'Unassessed';
export function incidentLocationLabel(incident:Incident) {
  const location = incident.locationVerified ? incident.reportedLocation : incident.reports[0]?.reportedLocation;
  return location || 'Location unknown';
}
export const initials=(name:string)=>name.split(/\s+/).slice(0,2).map(part=>part[0]??'').join('').toUpperCase()||'OP';
