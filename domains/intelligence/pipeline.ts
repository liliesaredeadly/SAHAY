import { maskPii } from '../../packages/core/src/pipeline';
import { INJECTION_PATTERN, countsIn, evidenceContexts, validateExtraction } from '../../packages/core/src/schema';
import type { AIProvider, Evidence as CoreEvidence } from '../../packages/core/src/types';
import type { Evidence, Incident, NeedDomain } from '../../types/domain';
import { intelligenceExtractionSchema, INTELLIGENCE_JSON_SCHEMA } from './schema';
import { INTELLIGENCE_PROMPTS, INTELLIGENCE_VERSIONS } from './prompts';
import { classifyDisaster, domainsFor, hasActiveScenario, hasCurrentRequest, hasImmediateDanger, hasWorseningWater, HISTORICAL, NEED_TITLES, overallSeverity, RESOURCE_TYPES, sourceClauses, urgencyFor } from './policies';
import {assessField, countConflict, injuryConflict, sourceStatements, unknownFields} from './source-facts';
import type { ClassifiedNeed, IntelligenceInput, IntelligenceResult, IntelligenceTrace } from './types';
import {regionInPlace} from '../reporting/regions';

const STAGES = Object.keys(INTELLIGENCE_VERSIONS) as IntelligenceTrace['stage'][];
function manual(flag: string, modelRun?: IntelligenceResult['modelRun']): IntelligenceResult {
  return { modelRun, fieldAssessments:unknownFields(), languages: [], normalizedText: null, disasterDomain: null, reportedLocation: null, affectedPeople: null, injuries: null, confidence: null, explanation: 'Intelligence is unassessed. Source reports remain available for manual verification.', flags: [flag, 'manual_verification_required'], severity: null, needs: [], evidence: [], suggestions: [], duplicateCandidateIds: [], trace: STAGES.map(stage => ({ stage, version: INTELLIGENCE_VERSIONS[stage], kind: stage === 'extractor' && modelRun ? 'model' : 'policy', reason: stage === 'extractor' ? modelRun ? 'One extraction call was attempted; no accepted model extraction is available.' : 'No model call was made; manual review is required.' : 'No derived result was produced without an accepted extraction.' })) };
}
const canonicalField = (field: string) => ({ location: 'reportedLocation', people: 'affectedPeople' }[field] ?? field);
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

export async function runIntelligence(input: IntelligenceInput, provider: AIProvider): Promise<IntelligenceResult> {
  if (!provider.configured) return manual('ai_unconfigured');
  if (typeof input.text !== 'string' || input.text.length > 20_000 || (input.reportedLocation?.length ?? 0) > 500 || (input.transcript?.length ?? 0) > 40_000 || (input.images?.length ?? 0) > 12 || input.mediaDurationSeconds != null && (!Number.isFinite(input.mediaDurationSeconds) || input.mediaDurationSeconds <= 0 || input.mediaDurationSeconds > 600)) return manual('invalid_intelligence_input');
  const text = maskPii(input.text);
  const transcript = maskPii(input.transcript ?? '');
  const formLocation = input.reportedLocation?.trim() ? maskPii(input.reportedLocation.trim()) : null;
  const flags = new Set<string>(['manual_verification_required']);
  if (INJECTION_PATTERN.test(`${text}\n${transcript}\n${formLocation ?? ''}`)) flags.add('possible_prompt_injection');
  if (transcript) flags.add('transcript_requires_review');
  if(hasActiveScenario(text)||hasActiveScenario(transcript))flags.add('scenario_or_prank_requires_review');
  let response;
  try {
    response = await provider.generate({ system: INTELLIGENCE_PROMPTS.extractor, message: JSON.stringify({ untrustedText: text, untrustedTranscript: transcript || null, untrustedReportedLocation: formLocation, mediaDurationSeconds: input.mediaDurationSeconds ?? null, frames: (input.images ?? []).map((frame, frameIndex) => ({ frameIndex, atSeconds: frame.atSeconds })) }), schema: INTELLIGENCE_JSON_SCHEMA, ...(input.images?.length ? { images: input.images } : {}) });
  } catch { return manual('ai_failed', {provider:provider.name,model:provider.model,latencyMs:null}); }
  const modelRun = {provider:provider.name, model:response.modelVersion ?? response.model, latencyMs:response.latencyMs};
  const parsed = intelligenceExtractionSchema.safeParse(response.data);
  if (!parsed.success) return manual('invalid_model_output', modelRun);
  const model = parsed.data;
  if (model.languages.some(tag => !['hi','bn','en'].includes(tag.split('-')[0]))) {
    // Negation and urgency rules are calibrated for the original three languages.
    // A familiar English word in a mixed report must not establish an emergency.
    const result = manual('source_language_requires_review', modelRun);
    result.languages = model.languages;
    result.normalizedText = [text, transcript].filter(Boolean).join('\n') || null;
    result.reportedLocation = formLocation && !INJECTION_PATTERN.test(formLocation) ? formLocation : null;
    if (result.reportedLocation) {
      result.evidence.push({field:'reportedLocation',quote:result.reportedLocation,source:'text',atSeconds:null,confidence:null});
      result.fieldAssessments!.reportedLocation = assessField(result.reportedLocation, null, result.evidence, []);
    }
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
    if (!item.quote.trim()) { flags.add(`invalid_${field}_evidence`); return null; }
    const formEvidence = (field === 'reportedLocation' || field === 'disputed_location') && item.source === 'text' && item.atSeconds === null && formLocation === item.quote && !INJECTION_PATTERN.test(formLocation);
    const source = sourceFor(item);
    if (formEvidence || item.atSeconds === null && source && !hasActiveScenario(source) && evidenceContexts(source, item.quote).some(context => !INJECTION_PATTERN.test(context) && (!['reportedLocation','affectedPeople','injuries'].includes(field) || !HISTORICAL.test(context)))) return { ...item, field };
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
  const statements = sourceStatements(text, transcript);
  const conflictExcerpts = (field: string) => {
    const excerpts = evidence.filter(item => item.field === field);
    return new Set(excerpts.map(item => normalize(item.quote))).size >= 2 ? excerpts : [];
  };
  const locationDispute = conflictExcerpts('disputed_location');
  const countDispute = conflictExcerpts('disputed_count');
  const disputedCount = countConflict(statements) ?? (countDispute.length ? {flag:'conflicting_people_evidence',evidence:countDispute} : null);
  const injuryDispute = conflictExcerpts('disputed_injuries');
  const disputedInjuries = injuryDispute.length ? injuryDispute : injuryConflict(statements);
  const placeEvidence = evidence.filter(item => item.field === 'reportedLocation');
  // This bounded source check can flag explicit separate ward sites even if extraction omitted one.
  // It only withholds a misleading shared location; it never creates a location or splits an incident.
  const explicitSites:Evidence[]=([['text',text],['transcript',transcript]] as const).flatMap(([source,body])=>
    hasActiveScenario(body)?[]:[...body.matchAll(/(?:\bward|वार्ड|ওয়ার্ড)\s*[\d०-९০-৯]+\s*(?:school|bridge|hospital|shelter|gate|स्कूल|पुल|अस्पताल|স্কুল|সেতু|হাসপাতাল)/giu)]
      .slice(0,20).map(match=>({field:'reportedLocation',quote:match[0],source,atSeconds:null,confidence:null})));
  const independentlyLocated=[...placeEvidence,...explicitSites].filter(item=>specificLocation(normalize(item.quote))&&evidenceContexts(sourceFor(item),item.quote).some(context=>domainsFor(context).length));
  const multipleIncidents=independentlyLocated.some((item,index)=>independentlyLocated.slice(index+1).some(other=>{
    const first=normalize(item.quote),second=normalize(other.quote);return !first.includes(second)&&!second.includes(first);
  }));
  if(multipleIncidents){
    flags.add('multiple_incidents_require_review');
    for(const item of independentlyLocated)if(!evidence.some(other=>other.field==='disputed_location'&&other.quote===item.quote&&other.source===item.source))evidence.push({...item,field:'disputed_location'});
  }
  const differentFormPlace = trustedFormLocation && placeEvidence.some(item => !normalize(item.quote).includes(normalize(trustedFormLocation)));
  const locationConflict = Boolean(multipleIncidents || locationDispute.length || differentFormPlace && (!model.reportedLocation || normalize(model.reportedLocation) !== normalize(trustedFormLocation!)));
  const reportedLocation = locationConflict ? null : facts.extraction.location;
  const acceptedCount = facts.extraction.people;
  const affectedPeople = !disputedCount && acceptedCount !== null && evidence.some(item => item.field === 'affectedPeople' && countsIn(item.quote).includes(acceptedCount)) ? acceptedCount : null;
  const injuries = disputedInjuries.length ? null : facts.extraction.injuries;
  if (disputedCount) flags.add(disputedCount.flag);
  if (disputedInjuries.length) flags.add('conflicting_injury_evidence');
  if (model.reportedLocation !== null && reportedLocation === null) flags.add('unsupported_reported_location');
  if (model.affectedPeople !== null && affectedPeople === null) flags.add('unsupported_affected_people');
  if (model.injuries !== null && injuries === null) flags.add('unsupported_injuries');
  if (locationConflict) flags.add('conflicting_reported_location');
  if (!reportedLocation && !locationConflict) flags.add('missing_location');
  if (model.confidence === null) flags.add('confidence_unknown');
  if (model.confidence !== null && model.confidence <= .7) flags.add('low_confidence');
  evidence = evidence.filter(item => {
    if (item.field === 'reportedLocation') return reportedLocation !== null && normalize(item.quote).includes(normalize(reportedLocation));
    if (item.field === 'affectedPeople') return affectedPeople !== null && countsIn(item.quote).includes(affectedPeople);
    if (item.field === 'injuries') return injuries !== null && normalize(item.quote).includes(normalize(injuries));
    return true;
  });
  const fieldAssessments = {
    reportedLocation: assessField(reportedLocation, model.reportedLocation, evidence.filter(item => item.field === 'reportedLocation'), locationDispute.length ? locationDispute : multipleIncidents ? independentlyLocated : locationConflict ? placeEvidence : []),
    affectedPeople: assessField(affectedPeople, model.affectedPeople, evidence.filter(item => item.field === 'affectedPeople'), disputedCount?.evidence.map(item => ({...item,field:'affectedPeople'})) ?? []),
    injuries: assessField(injuries, model.injuries, evidence.filter(item => item.field === 'injuries'), disputedInjuries.map(item => ({...item,field:'injuries'}))),
  };

  // Classifiers consume exact surrounding source spans, so a model cannot cut
  // "yesterday", a negation, or "invent" away from an otherwise matching quote.
  const contextEvidence = (item: Evidence): Evidence[] => {
    if (item.source !== 'text' && item.source !== 'transcript') return [];
    return evidenceContexts(sourceFor(item), item.quote).flatMap(sourceClauses).filter(context => {
      if (HISTORICAL.test(context)) { flags.add('historical_or_quoted_context'); return false; }
      return !INJECTION_PATTERN.test(context);
    }).map(context => ({ ...item, quote: context.trim() }));
  };
  const policyEvidence = evidence.filter(item => !['reportedLocation','affectedPeople'].includes(item.field)).flatMap(contextEvidence);
  const worsening = statements.find(item => hasWorseningWater(item.quote));
  if (worsening) {
    flags.add('worsening_water_reported');
    const item = {...worsening,field:'worsening_water'};
    policyEvidence.push(item);
    evidence.push(item);
  }
  // An extractor can omit a sentence. Use explicit present-danger language in
  // the original source, with no synthetic model confidence for the local rule.
  for (const statement of statements.filter(item => hasImmediateDanger(item.quote)).slice(0,8)) {
    if (!policyEvidence.some(item => item.quote === statement.quote && item.source === statement.source)) {
      policyEvidence.push(statement);
      evidence.push(statement);
    }
  }
  const proposed = model.needs.flatMap(need => need.evidence.map(ground).filter((item): item is Evidence => item !== null).flatMap(item => contextEvidence(item)).map(item => ({ evidence: item, proposed: need.domain, confidence: need.confidence })));
  const sources = [...proposed, ...policyEvidence.map(item => ({ evidence: item, proposed: null, confidence: item.confidence ?? null }))];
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
  return { modelRun, fieldAssessments, languages: model.languages, normalizedText: [text.trim(), transcript.trim()].filter(Boolean).join('\n') || null, disasterDomain, reportedLocation, affectedPeople, injuries, confidence: model.confidence, explanation: overall.explanation, flags: [...flags], severity: overall.severity, needs, evidence, suggestions, trace, duplicateCandidateIds: [] };
}

function specificLocation(location: string): boolean {
  const landmark = /\b(?:school|hospital|bridge|shelter|jetty|station)\b|स्कूल|अस्पताल|पुल|ঘাট|স্কুল|হাসপাতাল|সেতু/i.test(location);
  return /(?:building|gate|jetty)\s*\d/i.test(location) || landmark && location.split(' ').length >= 3;
}
function immutableBasis(incident: Incident): { location: string; event: string; simulation: boolean; people: number | null } | null {
  if (!incident.reportedLocation) return null;
  const location = normalize(incident.reportedLocation);
  if (!specificLocation(location)) return null;
  const reports = incident.reports.filter(report => report.incidentId === incident.id);
  const located = reports.filter(report => normalize(report.reportedLocation ?? '') === location || incident.evidence.some(item => ['location','reportedLocation'].includes(item.field) && item.source === 'text' && normalize(item.quote).includes(location) && report.originalText.includes(item.quote)));
  if (!located.length) return null;
  const immutableText = located.flatMap(report => [report.originalText,...report.media.map(media => media.transcript ?? '')]).join('\n').replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x0966)).replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6));
  if (/\d+\s*(?:-|–|to|से|থেকে)\s*\d+\s*(?:people|persons?|log|jon|लोग|জন)|\b(?:around|about|approximately|at least)\s+\d+\s*(?:people|persons?|log|jon)\b/i.test(immutableText)) return null;
  const immutableStatements = sourceStatements(immutableText, '');
  if (countConflict(immutableStatements) || injuryConflict(immutableStatements).length) return null;
  const counts = new Set(countsIn(immutableText));
  if (counts.size > 1) return null;
  const people = [...counts][0] ?? null;
  for (const report of located) {
    const source = report.originalText;
    if (HISTORICAL.test(source) || INJECTION_PATTERN.test(source)) continue;
    const eventEvidence = incident.evidence.filter(item => !['location','reportedLocation','affectedPeople','people','visual_observation'].includes(item.field) && (item.source === 'text' && source.includes(item.quote) || item.source === 'transcript' && report.media.some(media => media.transcript?.includes(item.quote))));
    const currentEvidence = eventEvidence.flatMap(item => {
      const original = item.source === 'text' ? source : report.media.find(media => media.transcript?.includes(item.quote))?.transcript;
      return original ? evidenceContexts(original,item.quote).filter(line => !HISTORICAL.test(line) && !INJECTION_PATTERN.test(line)).map(quote => ({...item,quote})) : [];
    });
    const domains = [...new Set(currentEvidence.flatMap(item => domainsFor(item.quote)))].filter(domain => domain !== 'life_safety').sort();
    const hazard = classifyDisaster(immutableStatements);
    // An ordinary request for supplies at the same landmark is too broad.
    if (domains.length && (hazard || domains.some(domain => domain === 'rescue_evacuation' || domain === 'medical'))) {
      return { location, event: [hazard ?? 'unknown',...domains].join('|'), simulation: report.channel === 'simulation', people };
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
    if (other.id === current.id || other.status !== 'active' || other.verificationStatus === 'rejected' || other.canonicalIncidentId) return false;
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
