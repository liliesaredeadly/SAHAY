import type { DisasterDomain, Evidence, NeedDomain, Severity, Urgency } from '../../types/domain';
import type { ProviderImage } from '../../packages/core/src/types';
import type {RegionCode} from '../reporting/regions';

export interface IntelligenceInput { text: string; reportedLocation?: string | null; images?: ProviderImage[]; transcript?: string | null; mediaDurationSeconds?: number | null }
export interface ClassifiedNeed { domain: NeedDomain; title: string; urgency: Urgency | null; confidence: number | null; explanation: string; evidence: Evidence[] }
export interface IntelligenceTrace { stage: 'extractor' | 'disaster_classifier' | 'humanitarian_needs_classifier' | 'prioritizer' | 'deduplicator' | 'resource_planner' | 'auditor'; version: string; kind: 'model' | 'policy'; reason: string }
export interface IntelligenceResult {
  modelRun?: {provider: string; model: string; latencyMs: number | null};
  fieldAssessments?: Record<'reportedLocation' | 'affectedPeople' | 'injuries', {
    status: 'reported' | 'missing' | 'conflicting' | 'unsupported' | 'unassessed';
    confidence: number | null;
    evidence: Evidence[];
  }>;
  readingRegion?: RegionCode | null;
  languages: string[]; normalizedText: string | null; disasterDomain: DisasterDomain | null; reportedLocation: string | null; affectedPeople: number | null; injuries: string | null; confidence: number | null;
  explanation: string; flags: string[]; severity: Severity | null; needs: ClassifiedNeed[]; evidence: Evidence[];
  suggestions: Array<{ needDomain: NeedDomain; resource: string; rationale: string; urgency: Urgency | null }>;
  trace: IntelligenceTrace[]; duplicateCandidateIds: string[];
}
