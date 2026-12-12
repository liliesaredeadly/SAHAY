import type {LanguagePreference, ReportTranslations} from '../domains/reporting/regions';
export const DISASTERS = ['flood','cyclone','fire','earthquake','landslide','infrastructure','other'] as const;
export const NEED_DOMAINS = ['food_water','rescue_evacuation','medical','life_safety','shelter','missing_persons','vulnerable_population','utilities','sanitation','other'] as const;
export type DisasterDomain = typeof DISASTERS[number];
export type NeedDomain = typeof NEED_DOMAINS[number];
export type Role = 'administrator' | 'operator' | 'field_viewer' | 'citizen';
export const canReview = (role: Role) => role === 'operator' || role === 'administrator';
export interface ReportReceipt {
  id: string;
  submitted_at: string;
  message: string;
  place: string | null;
  attachment_count: number;
  review_status: 'received' | 'reviewed' | 'rejected' | 'resolved';
}
export type Urgency = 'U0'|'U1'|'U2'|'U3'|'U4';
export type Severity = 'S0'|'S1'|'S2'|'S3'|'S4';
export type NeedStatus = 'OPEN'|'ACKNOWLEDGED'|'IN_PROGRESS'|'RESOLUTION_PENDING'|'RESOLVED';
export type VerificationStatus = 'needs_verification'|'confirmed'|'rejected';
export interface Profile {id:string; displayName:string; role:Role; awaitingStaffApproval?:boolean;}
export interface Evidence {field:string; quote:string; source:'text'|'transcript'|'image'|'video'; atSeconds:number|null; mediaId?:string; confidence?: number|null;}
export interface HumanitarianNeed {id:string; incidentId:string; domain:NeedDomain; title:string; urgency:Urgency|null; confidence:number|null; explanation:string; evidence:Evidence[]; status:NeedStatus; version:number; updatedAt:string; resolutionNotes:string|null;}
export interface MediaAsset {id:string; reportId:string; kind:'image'|'video'|'audio'; status:'pending'|'processing'|'ready'|'rejected'; filename:string; mime:string; bytes:number; durationSeconds:number|null; playbackUrl:string|null; transcript:string|null; error:string|null;}
export interface OriginalReport extends LanguagePreference {translations?:ReportTranslations|null; id:string; incidentId:string; originalText:string; reportedLocation:string|null; createdAt:string; channel:'web'|'bulk'|'simulation'|'sms'|'hotspot'; processingStatus:'queued'|'processing'|'ready'|'failed'; language:string[]; normalizedText:string|null; media:MediaAsset[]; error:string|null;}
export interface ResourceSuggestion {id:string; needDomain:NeedDomain; resource:string; rationale:string; urgency:Urgency|null;}
export type IncidentLifecycle = 'received'|'processing'|'needs_verification'|'verified'|'assigned'|'in_progress'|'resolved'|'rejected';
export interface Incident {linkedSourcesNextCursor?:string|null;lifecycle?:IncidentLifecycle; escalatedAt?:string|null; id:string; title:string; disasterDomain:DisasterDomain|null; severity:Severity|null; verificationStatus:VerificationStatus; status:'active'|'resolved'|'rejected'; reportedLocation:string|null; locationVerified:boolean; latitude:number|null; longitude:number|null; affectedPeople:number|null; injuries:string|null; confidence:number|null; explanation:string; flags:string[]; needs:HumanitarianNeed[]; reports:OriginalReport[]; suggestions:ResourceSuggestion[]; evidence:Evidence[]; duplicateCandidateIds:string[]; canonicalIncidentId?:string|null; createdAt:string; updatedAt:string; version:number;}
export interface AuditEntry {detail?:Record<string,unknown>;actorRole?:Role|"service_role"; resource?:string; quantity?:number; unit?:string; id:string; incidentId:string|null; actorId:string|null; action:string; notes:string|null; createdAt:string;}
export interface AuditPage {entries:AuditEntry[];nextCursor:string|null;}
export interface DashboardData {incidents:Incident[]; profile:Profile; configured:boolean; demo:boolean;}
export const DISCLAIMER = 'SAHAY is an AI-powered disaster-response decision-support prototype. It is not an emergency service and does not replace official emergency authorities or human decision-making.';
