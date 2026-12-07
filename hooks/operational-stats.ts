import type {Incident} from '../types/domain';
export interface OperationalStats{total:number;totalReported?:number;active:number;critical:number;awaitingVerification:number;unassessed?:number;openNeeds:number;resolved:number;severity:Record<string,number>;disasters:Record<string,number>;needs:Record<string,number>}
export function deriveDemoStats(incidents:Incident[]):OperationalStats{
 const visible=incidents.filter(incident=>!incident.canonicalIncidentId);
 const active=visible.filter(incident=>incident.status==='active');
 const needs=visible.flatMap(incident=>incident.needs);
 const countBy=(values:Array<string|null>):Record<string,number>=>values.reduce<Record<string,number>>((counts,value)=>{const key=value??'unknown';counts[key]=(counts[key]??0)+1;return counts;},{});
 return {
  total:visible.length,
  totalReported:new Set(incidents.flatMap(incident=>incident.reports.map(report=>report.id))).size,
  active:active.length,
  critical:active.filter(incident=>incident.severity==='S0'||incident.severity==='S1'||incident.needs.some(need=>need.status!=='RESOLVED'&&(need.urgency==='U0'||need.urgency==='U1'))).length,
  awaitingVerification:visible.filter(incident=>incident.verificationStatus==='needs_verification').length,
  unassessed:active.filter(incident=>incident.severity===null).length,
  openNeeds:active.reduce((count,incident)=>count+incident.needs.filter(need=>need.status!=='RESOLVED').length,0),
  resolved:visible.filter(incident=>incident.status==='resolved').length,
  severity:countBy(visible.map(incident=>incident.severity)),
  disasters:countBy(visible.map(incident=>incident.disasterDomain)),
  needs:countBy(needs.map(need=>need.domain)),
 };
}
