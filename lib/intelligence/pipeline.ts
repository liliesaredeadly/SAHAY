import { maskPii } from '../../packages/core/src/pipeline';
import { INJECTION_PATTERN, evidenceContexts, validateExtraction } from '../../packages/core/src/schema';
import type { AIProvider, Evidence as CoreEvidence } from '../../packages/core/src/types';
import type { Evidence, Incident, NeedDomain } from '../../types/domain';
import { intelligenceExtractionSchema, INTELLIGENCE_JSON_SCHEMA } from '../validation/intelligence';
import { INTELLIGENCE_PROMPTS, INTELLIGENCE_VERSIONS } from '../ai/prompts';
import { classifyDisaster, domainsFor, hasCurrentRequest, HISTORICAL, NEED_TITLES, overallSeverity, RESOURCE_TYPES, urgencyFor } from './policies';
import type { ClassifiedNeed, IntelligenceInput, IntelligenceResult, IntelligenceTrace } from './types';
import {regionInPlace} from '../languages/regions';

const STAGES = Object.keys(INTELLIGENCE_VERSIONS) as IntelligenceTrace['stage'][];
function manual(flag: string, modelAttempted = false): IntelligenceResult {
  return { languages: [], normalizedText: null, disasterDomain: null, reportedLocation: null, affectedPeople: null, injuries: null, confidence: null, explanation: 'Intelligence is unassessed. Source reports remain available for manual verification.', flags: [flag, 'manual_verification_required'], severity: null, needs: [], evidence: [], suggestions: [], duplicateCandidateIds: [], trace: STAGES.map(stage => ({ stage, version: INTELLIGENCE_VERSIONS[stage], kind: stage === 'extractor' && modelAttempted ? 'model' : 'policy', reason: stage === 'extractor' ? modelAttempted ? 'One extraction call was attempted; no accepted model extraction is available.' : 'No model call was made; manual review is required.' : 'No derived result was produced without an accepted extraction.' })) };
}
const canonicalField = (field: string) => ({ location: 'reportedLocation', people: 'affectedPeople' }[field] ?? field);
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

export async function runIntelligence(input: IntelligenceInput, provider: AIProvider): Promise<IntelligenceResult> {
  if (!provider.configured) return manual('ai_unconfigured');
  if (typeof input.text !== 'string' || input.text.length > 20_000 || (input.transcript?.length ?? 0) > 40_000 || (input.images?.length ?? 0) > 12 || input.mediaDurationSeconds != null && (!Number.isFinite(input.mediaDurationSeconds) || input.mediaDurationSeconds <= 0 || input.mediaDurationSeconds > 600)) return manual('invalid_intelligence_input');
  const text = maskPii(input.text);
  const transcript = maskPii(input.transcript ?? '');
  const formLocation = input.reportedLocation?.trim() ? maskPii(input.reportedLocation.trim()) : null;
  const flags = new Set<string>(['manual_verification_required']);
  if (INJECTION_PATTERN.test(`${text}\n${transcript}\n${formLocation ?? ''}`)) flags.add('possible_prompt_injection');
  if (transcript) flags.add('transcript_requires_review');
  let response;
  try {
    response = await provider.generate({ system: INTELLIGENCE_PROMPTS.extractor, message: JSON.stringify({ untrustedText: text, untrustedTranscript: transcript || null, untrustedReportedLocation: formLocation, mediaDurationSeconds: input.mediaDurationSeconds ?? null, frames: (input.images ?? []).map((frame, frameIndex) => ({ frameIndex, atSeconds: frame.atSeconds })) }), schema: INTELLIGENCE_JSON_SCHEMA, ...(input.images?.length ? { images: input.images } : {}) });
  } catch { return manual('ai_failed', true); }
  const parsed = intelligenceExtractionSchema.safeParse(response.data);
  if (!parsed.success) return manual('invalid_model_output', true);
  const model = parsed.data;
  if (model.languages.some(tag => !['hi','bn','en'].includes(tag.split('-')[0]))) {
    // Negation and urgency rules are calibrated for the original three languages.
    // A familiar English word in a mixed report must not establish an emergency.
    const result = manual('source_language_requires_review', true);
    result.languages = model.languages;
    result.normalizedText = [text, transcript].filter(Boolean).join('\n') || null;
    result.reportedLocation = formLocation && !INJECTION_PATTERN.test(formLocation) ? formLocation : null;
    if (!formLocation && model.reportedLocation && !flags.has('possible_prompt_injection')) {
      const place = model.reportedLocation;
      const grounded = model.evidence.some(item => canonicalField(item.field) === 'reportedLocation' &&
        item.atSeconds === null && item.quote.includes(place) &&
        (item.source === 'text' ? text : item.source === 'transcript' ? transcript : '').includes(item.quote));
      if (grounded) result.readingRegion = regionInPlace(place);
    }
    result.explanation = 'A language reviewer must assess the original wording and urgency.';
    result.flags = [...new Set([...result.flags, ...flags])];
    result.trace[0].reason = 'Language labels received. Automated triage is withheld pending language review.';
    return result;
  }
  const sourceFor = (item: Evidence) => item.source === 'text' ? text : item.source === 'transcript' ? transcript : '';
  const ground = (item: Evidence): Evidence | null => {
    const field = canonicalField(item.field);
    const formEvidence = field === 'reportedLocation' && item.source === 'text' && item.atSeconds === null && formLocation === item.quote && !INJECTION_PATTERN.test(formLocation);
    const source = sourceFor(item);
    if (formEvidence || item.atSeconds === null && source && evidenceContexts(source, item.quote).some(context => !INJECTION_PATTERN.test(context))) return { ...item, field };
    flags.add(`invalid_${field}_evidence`);
    return null;
  };
  let evidence = model.evidence.map(ground).filter((item): item is Evidence => item !== null);
  const trustedFormLocation = formLocation && !INJECTION_PATTERN.test(formLocation) ? formLocation : null;
  if (trustedFormLocation && !evidence.some(item => item.field === 'reportedLocation' && item.quote === trustedFormLocation)) evidence.push({ field: 'reportedLocation', quote: trustedFormLocation, source: 'text', atSeconds: null });
  const source = `${text}\n${transcript}${trustedFormLocation ? `\nReported location: ${trustedFormLocation}` : ''}`;
  const coreEvidence = evidence.filter(item => ['reportedLocation','affectedPeople','injuries','urgency'].includes(item.field)).map(item => ({ field: ({ reportedLocation: 'location', affectedPeople: 'people' }[item.field] ?? item.field) as CoreEvidence['field'], quote: item.quote }));
  const facts = validateExtraction({ languages: model.languages, location: trustedFormLocation ?? model.reportedLocation, people: model.affectedPeople, peopleText: model.peopleText, injuries: model.injuries, resources: null, urgency: 'unassessed', confidence: model.confidence ?? 1, reason: '', evidence: coreEvidence, observations: [] }, source);
  for (const flag of facts.flags) if (flag !== 'missing_location') flags.add(flag);
  const reportedLocation = facts.extraction.location;
  const affectedPeople = facts.extraction.people;
  const injuries = facts.extraction.injuries;
  if (model.reportedLocation !== null && reportedLocation === null) flags.add('unsupported_reported_location');
  if (model.affectedPeople !== null && affectedPeople === null) flags.add('unsupported_affected_people');
  if (model.injuries !== null && injuries === null) flags.add('unsupported_injuries');
  if (trustedFormLocation && model.reportedLocation && normalize(model.reportedLocation) !== normalize(trustedFormLocation)) flags.add('conflicting_reported_location');
  if (!reportedLocation) flags.add('missing_location');
  if (model.confidence === null) flags.add('confidence_unknown');
  if (model.confidence !== null && model.confidence <= .7) flags.add('low_confidence');
  evidence = evidence.filter(item => !(item.field === 'reportedLocation' && reportedLocation === null || item.field === 'affectedPeople' && affectedPeople === null || item.field === 'injuries' && injuries === null));

  // Classifiers consume exact surrounding source spans, so a model cannot cut
  // "yesterday", a negation, or "invent" away from an otherwise matching quote.
  const contextEvidence = (item: Evidence): Evidence[] => {
    if (item.source !== 'text' && item.source !== 'transcript') return [];
    return evidenceContexts(sourceFor(item), item.quote).filter(context => {
      if (HISTORICAL.test(context)) { flags.add('historical_or_quoted_context'); return false; }
      return !INJECTION_PATTERN.test(context);
    }).map(context => ({ ...item, quote: context.trim() }));
  };
  const policyEvidence = evidence.filter(item => !['reportedLocation','affectedPeople'].includes(item.field)).flatMap(contextEvidence);
  const proposed = model.needs.flatMap(need => need.evidence.map(ground).filter((item): item is Evidence => item !== null).flatMap(item => contextEvidence(item)).map(item => ({ evidence: item, proposed: need.domain, confidence: need.confidence })));
  const sources = [...proposed, ...policyEvidence.map(item => ({ evidence: item, proposed: null, confidence: model.confidence }))];
  const grouped = new Map<NeedDomain, { evidence: Evidence[]; confidence: number | null }>();
  for (const candidate of sources) {
    for (const domain of domainsFor(candidate.evidence.quote)) {
      const current = grouped.get(domain) ?? { evidence: [], confidence: candidate.confidence };
      if (!current.evidence.some(item => item.quote === candidate.evidence.quote && item.source === candidate.evidence.source)) current.evidence.push(candidate.evidence);
      if (candidate.confidence !== null) current.confidence = current.confidence === null ? candidate.confidence : Math.min(current.confidence, candidate.confidence);
      grouped.set(domain, current);
    }
    if (candidate.proposed === 'other' && hasCurrentRequest(candidate.evidence.quote) && !domainsFor(candidate.evidence.quote).length) grouped.set('other', { evidence: [candidate.evidence], confidence: candidate.confidence });
  }
  const needs: ClassifiedNeed[] = [...grouped].map(([domain, item]) => ({ domain, title: NEED_TITLES[domain], urgency: urgencyFor(domain, item.evidence), confidence: item.confidence, explanation: `Reported ${NEED_TITLES[domain].toLocaleLowerCase()} evidence: “${item.evidence[0]!.quote}”. Human verification is required.`, evidence: item.evidence }));
  if (needs.some(need => need.confidence !== null && need.confidence <= .7)) flags.add('low_confidence');
  const allPolicyEvidence = [...policyEvidence, ...needs.flatMap(need => need.evidence)];
  const disasterDomain = classifyDisaster(allPolicyEvidence);
  const overall = overallSeverity(needs, allPolicyEvidence);
  if (overall.severity === null) flags.add('severity_requires_review');
  const suggestions = needs.flatMap(need => (RESOURCE_TYPES[need.domain] ?? []).map(resource => ({ needDomain: need.domain, resource, rationale: `Resource type suggested for the grounded ${need.title.toLocaleLowerCase()} request; human review required.`, urgency: need.urgency }))).sort((a,b)=>Number(a.urgency?.[1]??5)-Number(b.urgency?.[1]??5));

  for (const observation of model.observations) {
    const frame = input.images?.[observation.frameIndex];
    const valid = frame && frame.atSeconds === observation.atSeconds && (observation.atSeconds === null || observation.atSeconds >= 0 && (input.mediaDurationSeconds == null || observation.atSeconds <= input.mediaDurationSeconds));
    if (!valid) { flags.add('invalid_visual_timestamp'); continue; }
    evidence.push({ field: 'visual_observation', quote: maskPii(observation.description), source: observation.atSeconds === null ? 'image' : 'video', atSeconds: observation.atSeconds, ...(frame.mediaId?{mediaId:frame.mediaId}:{}) });
    flags.add('visual_observations_require_review');
  }
  if (input.images?.length) flags.add('visual_observations_require_review');
  const trace: IntelligenceTrace[] = STAGES.map(stage => ({ stage, version: INTELLIGENCE_VERSIONS[stage], kind: stage === 'extractor' ? 'model' : 'policy', reason: ({ extractor: 'One bounded structured model call; output schema and exact source evidence checked locally.', disaster_classifier: disasterDomain ? `Current source wording supports ${disasterDomain}; this is not independent incident verification.` : 'Current evidence does not establish a single disaster domain.', humanitarian_needs_classifier: `${needs.length} independently grounded humanitarian needs classified.`, prioritizer: overall.explanation, deduplicator: reportedLocation ? 'Specific immutable source location, event and time gates apply when a comparison corpus is supplied. No automatic merge.' : 'Missing location prohibits duplicate suggestions. No reports merged.', resource_planner: `${suggestions.length} resource-type suggestions from accepted needs; no stock, team or dispatch claims.`, auditor: `Local grounding and safety checks applied. Review flags: ${[...flags].join(', ')}.` })[stage] }));
  return { languages: model.languages, normalizedText: [text.trim(), transcript.trim()].filter(Boolean).join('\n') || null, disasterDomain, reportedLocation, affectedPeople, injuries, confidence: model.confidence, explanation: overall.explanation, flags: [...flags], severity: overall.severity, needs, evidence, suggestions, trace, duplicateCandidateIds: [] };
}

function specificLocation(location: string): boolean { return /(?:ward|block|sector|street|road|building|gate|jetty)\s*\d|वार्ड\s*[\d०-९]|ওয়ার্ড\s*[\d০-৯]/i.test(location) || /(?:school|hospital|bridge|shelter)/i.test(location) && location.split(' ').length >= 3; }
function immutableBasis(incident: Incident): { location: string; event: string; simulation: boolean; people: number | null } | null {
  if (!incident.reportedLocation) return null;
  const location = normalize(incident.reportedLocation);
  if (!specificLocation(location)) return null;
  const reports = incident.reports.filter(report => report.incidentId === incident.id);
  const located = reports.filter(report => normalize(report.reportedLocation ?? '') === location || incident.evidence.some(item => ['location','reportedLocation'].includes(item.field) && item.source === 'text' && normalize(item.quote).includes(location) && report.originalText.includes(item.quote)));
  if (!located.length) return null;
  const immutableText = located.flatMap(report => [report.originalText,...report.media.map(media => media.transcript ?? '')]).join('\n').replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x0966)).replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6));
  if (/\d+\s*(?:-|–|to|से|থেকে)\s*\d+\s*(?:people|persons?|log|jon|लोग|জন)|\b(?:around|about|approximately|at least)\s+\d+\s*(?:people|persons?|log|jon)\b/i.test(immutableText)) return null;
  const counts = new Set([...immutableText.matchAll(/(?:\b(\d+)\s*(?:people|persons?|children|log\b|jon\b))|(?:(\d+)\s*(?:लोग|जन|জন|মানুষ))/gu)].map(match => Number(match[1] ?? match[2])));
  if (counts.size > 1) return null;
  const people = [...counts][0] ?? null;
  for (const report of located) {
    const source = report.originalText;
    if (HISTORICAL.test(source) || INJECTION_PATTERN.test(source)) continue;
    const eventEvidence = incident.evidence.filter(item => !['location','reportedLocation','affectedPeople','people','visual_observation'].includes(item.field) && (item.source === 'text' && source.includes(item.quote) || item.source === 'transcript' && report.media.some(media => media.transcript?.includes(item.quote))));
    for (const item of eventEvidence) {
      const event = domainsFor(item.quote).filter(domain => domain !== 'life_safety').sort().join('|');
      if (event) return { location, event, simulation: report.channel === 'simulation', people };
    }
  }
  return null;
}
/** Candidate IDs only; never mutates or merges incidents or adds people counts. */
export function duplicateCandidates(current: Incident, others: Incident[]): string[] {
  const basis = immutableBasis(current);
  const time = Date.parse(current.createdAt);
  if (!basis || !Number.isFinite(time)) return [];
  return others.filter(other => {
    if (other.id === current.id || other.status === 'rejected' || other.verificationStatus === 'rejected') return false;
    const otherBasis = immutableBasis(other);
    if (!otherBasis || otherBasis.location !== basis.location || otherBasis.event !== basis.event || otherBasis.simulation !== basis.simulation) return false;
    if (basis.people !== null && otherBasis.people !== null && basis.people !== otherBasis.people) return false;
    const otherTime = Date.parse(other.createdAt);
    if (!Number.isFinite(otherTime) || Math.abs(time - otherTime) > 30 * 60_000) return false;
    if (current.affectedPeople !== null && other.affectedPeople !== null && current.affectedPeople !== other.affectedPeople) return false;
    if (current.injuries && other.injuries && normalize(current.injuries) !== normalize(other.injuries)) return false;
    return ![...current.flags,...other.flags].some(flag => /conflict|ambiguous|unsupported_reported_location|prompt_injection/.test(flag));
  }).slice(0,10).map(other => other.id);
}
