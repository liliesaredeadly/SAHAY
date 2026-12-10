import type {IntelligenceResult} from './types';

export function assessmentRecord(output: IntelligenceResult) {
  return {
    title: output.needs[0]?.title ?? 'Report awaiting human review',
    disaster_domain: output.disasterDomain,
    severity: output.severity,
    reported_location: output.reportedLocation,
    affected_people: output.affectedPeople,
    injuries: output.injuries,
    confidence: output.confidence,
    model_run: output.modelRun ?? null,
    field_assessments: output.fieldAssessments,
    explanation: output.explanation,
    flags: output.flags,
    evidence: output.evidence,
    language: output.languages,
    normalized_text: output.normalizedText,
    needs: output.needs,
    suggestions: output.suggestions.map(suggestion => ({
      need_domain: suggestion.needDomain,
      resource: suggestion.resource,
      rationale: suggestion.rationale,
      urgency: suggestion.urgency,
    })),
    duplicate_candidate_ids: output.duplicateCandidateIds,
    trace: output.trace,
  };
}
