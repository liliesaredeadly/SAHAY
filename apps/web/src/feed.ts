import type { Report } from '../../../packages/core/src/types';
export type FeedView = 'all' | 'critical' | 'needs_verification' | 'unassessed' | 'video' | 'saved' | 'reviewed' | 'missing_location';
export interface FeedSnapshot { items: Report[]; pending: Report[]; initialized: boolean }
export function mergeSnapshot(current:FeedSnapshot,incoming:Report[]):FeedSnapshot {
 if(!current.initialized)return {items:incoming,pending:[],initialized:true};
 const incomingById=new Map(incoming.map(report=>[report.id,report]));
 const known=new Set([...current.items,...current.pending].map(report=>report.id));
 const newer=(report:Report)=>{const next=incomingById.get(report.id);return next && next.version>=report.version ? next : report;};
 return {items:current.items.map(newer),pending:[...current.pending.map(newer),...incoming.filter(report=>!known.has(report.id))],initialized:true};
}
export function matchesView(report:Report,view:FeedView):boolean {
 if(view==='reviewed')return report.verificationStatus!=='needs_verification';
 if(report.verificationStatus==='rejected')return false;
 if(view==='all')return report.priority!=='unassessed';
 if(view==='critical')return report.priority==='critical';
 if(view==='unassessed')return report.priority==='unassessed';
 if(view==='needs_verification')return report.verificationStatus==='needs_verification';
 if(view==='video')return report.sourceType==='video';
 if(view==='saved')return report.saved;
 if(view==='missing_location')return !report.reportedLocation && !report.extraction?.location;
 return true;
}
export const displayValue = (value:string|number|null|undefined):string => value===null || value===undefined || value==='' ? 'Unknown' : String(value);
export const capitalise = (value:string):string => value.charAt(0).toUpperCase()+value.slice(1).replaceAll('_',' ');
export function reviewStatus(report:Report):string {
 if(report.verificationStatus==='rejected')return 'Rejected by operator';
 return report.verificationStatus==='operator_reviewed' ? 'Operator reviewed' : 'Needs human verification';
}
