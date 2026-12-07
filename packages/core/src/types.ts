export type Priority = 'critical' | 'high' | 'medium' | 'low' | 'unassessed';
export type ProcessingStatus = 'queued' | 'processing' | 'ready' | 'failed';
export type VerificationStatus = 'needs_verification' | 'operator_reviewed' | 'rejected';
export type EvidenceField = 'location' | 'people' | 'injuries' | 'resources' | 'urgency';
export interface Evidence { field: EvidenceField; quote: string }
export interface VideoObservation { description: string; atSeconds: number }
export interface Extraction {
  languages: Array<'hi' | 'bn' | 'en' | 'unknown'>;
  location: string | null;
  people: number | null;
  peopleText: string | null;
  injuries: string | null;
  resources: string[] | null;
  urgency: Priority;
  confidence: number;
  reason: string;
  evidence: Evidence[];
  observations: VideoObservation[];
}
export interface Assessment { priority: Priority; location: string | null; people: number | null; injuries: string | null; resources: string[] | null; reason: string }
export interface Suggestion { team: string; resources: string[]; rationale: string; availability: 'unknown' }
export interface StageTrace { stage: 'extractor' | 'prioritizer' | 'deduper' | 'planner' | 'auditor'; version: string; mode: 'model' | 'policy'; status: 'passed' | 'flagged' | 'failed'; detail: string; durationMs?: number }
export interface ProviderUsage { inputTokens: number; outputTokens: number }
export interface ProviderImage { dataUrl: string; atSeconds: number | null; mediaId?:string }
export interface ProviderInput { system: string; message: string; schema: Record<string, unknown>; video?: {dataUrl: string}; images?: ProviderImage[]; signal?: AbortSignal }
export interface ProviderResponse { data: unknown; model: string; usage?: ProviderUsage; latencyMs: number }
export interface AIProvider { name: string; model: string; configured: boolean; supportsVideo: boolean; generate(input: ProviderInput): Promise<ProviderResponse> }
export interface PipelineInput { message: string; video?: {dataUrl: string; durationSeconds: number} }
export interface PipelineResult { extraction: Extraction; priority: Priority; reason: string; confidence: number; flags: string[]; suggestions: Suggestion[]; trace: StageTrace[]; model: string; usage?: ProviderUsage }
export interface MediaRecord { id: string; status: 'pending' | 'processing' | 'ready' | 'rejected'; fileName: string; mime: string; bytes: number; durationSeconds: number | null; url: string | null; error: string | null }
export interface VerifiedLocation { label: string; lat: number; lng: number; verifiedAt: string }
export interface Report {
  id: string; createdAt: string; updatedAt: string; version: number;
  message: string; sourceType: 'text' | 'video'; reportedLocation: string | null;
  priority: Priority; reason: string; confidence: number | null;
  processingStatus: ProcessingStatus; processingError: string | null;
  verificationStatus: VerificationStatus; flags: string[];
  extraction: Extraction | null; assessment: Assessment | null;
  suggestions: Suggestion[]; trace: StageTrace[]; model: string | null;
  saved: boolean; note: string | null; rejectionReason: string | null;
  media: MediaRecord | null; verifiedLocation: VerifiedLocation | null;
  duplicateCandidateIds: string[]; groupId: string | null;
}
export interface ReportPage { reports: Report[]; nextCursor: string | null; total: number; counts: {critical: number; high: number; medium: number; low: number; unassessed: number; needsVerification: number; video: number}; revision: number }
export interface AppStatus { ai: {configured: boolean; provider: string; model: string; supportsVideo: boolean}; storage: 'local' | 's3'; database: 'sqlite' | 'postgres'; queue: 'database' | 'redis'; prototype: true; maxVideoBytes: number; maxVideoSeconds: number }
export interface AuditEvent { id: string; reportId: string; action: string; at: string; detail: Record<string, unknown> }
export interface ReviewAction { action: 'confirm' | 'edit' | 'reject' | 'undo' | 'save' | 'note' | 'verify_location'; version: number; assessment?: Assessment; reason?: string; note?: string; saved?: boolean; location?: {label: string; lat: number; lng: number} }
export interface IntakeInput { message: string; reportedLocation?: string | null; idempotencyKey?: string }
export interface SessionRecord { id: string; expiresAt: string }
