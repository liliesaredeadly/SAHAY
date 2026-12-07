import { EXTRACTOR_PROMPT, POLICY_VERSIONS, RESOURCE_CATALOG } from './prompts';
import { EXTRACTION_JSON_SCHEMA, ExtractionValidationError, INJECTION_PATTERN, evidenceContexts, validateExtraction } from './schema';
import type { AIProvider, Extraction, PipelineInput, PipelineResult, Priority, Report, StageTrace, Suggestion } from './types';

export type PipelineErrorCode = 'provider_unconfigured' | 'provider_failed' | 'invalid_extraction' | 'unsupported_video' | 'invalid_input';
export class PipelineError extends Error {
  constructor(readonly code: PipelineErrorCode, readonly retryable = false) {
    super(({ provider_unconfigured: 'AI is not configured. Manual review is available.', provider_failed: 'AI processing failed. Manual review is available.', invalid_extraction: 'AI returned invalid structured output. Manual review is available.', unsupported_video: 'The configured AI provider does not support video. Manual review is available.', invalid_input: 'The pipeline input is invalid. Manual review is available.' })[code]);
    this.name = 'PipelineError';
  }
}

/** Pattern masking is intentionally limited; submit synthetic data only. */
export function maskPii(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]')
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[ID]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '[ID]')
    .replace(/((?:passport|voter\s*id|national\s*id|identifier|id\s*number)\s*[:#-]?\s*)[A-Z0-9-]{6,20}\b/gi, '$1[ID]')
    .replace(/(?<!\d)(?:\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)/g, '[PHONE]')
    .replace(/(?<!\d)(?:\+\d{1,3}[ -]?)?(?:\(?\d{3}\)?[ -])\d{3}[ -]\d{4}(?!\d)/g, '[PHONE]')
    .replace(/((?:\bphone|\bmobile|\btel|\bcontact|\bcall|फोन|मोबाइल|ফোন)\s*[:#-]?\s*)\+?(?:\d[ -]?){6,14}\d(?!\d)/gi, '$1[PHONE]')
    .replace(/(?<!\d)\d{10,11}(?!\d)/g, '[PHONE]')
    .replace(/((?:\bname|नाम|নাম)\s*:\s*)[^;\n,.]+/gi, '$1[NAME]');
}

const HISTORICAL = /\b(?:yesterday|last\s+(?:night|week|month|year)|earlier|previously|drill|simulation|hypothetical|pretend|he said|she said|quoted|would|might happen)\b|बीते|कल\s|अभ्यास|গতকাল|মহড়া/i;
const NEGATIVE_DANGER = /\b(?:no one|nobody|not\s+(?:trapped|injured|in danger)|no\s+(?:injur\w*|danger)|safe(?:\s+now)?|non[- ]?urgent)\b|कोई\s+घायल\s+नहीं|सुरक्षित|আহত\s+নয়|নিরাপদ/i;
const NEGATED_CLAIM = /\b(?:no one|nobody)\s+(?:(?:is|are|was|were)\s+)?(?:trapped|stranded|stuck|drowning)|\bnot\s+(?:trapped|stranded|stuck|drowning|in danger)|\b(?:not|no|without|don't)\b.*\b(?:need|rescue|boat|injur\w*)\b|\bno\s+(?:injur\w*|danger)\b|नहीं|আহত\s+নয়/i;
const NEGATED_LIFE_DANGER = /\b(?:no one|nobody)\s+(?:(?:is|are|was|were)\s+)?(?:trapped|stranded|stuck|drowning)|\bnot\s+(?:trapped|stranded|stuck|drowning|in danger)|\bwater\s+(?:is\s+)?not\s+rising|\bno\s+(?:rising water|danger)\b|फंसे\s+नहीं|आटके\s+नहीं|আটকে\s+নেই/i;
const TRAPPED = /\b(?:trapped|stranded|stuck|fase|phanse|fasse)\b|फंस|फँस|আটকে|আটকা/i;
const RISING = /\b(?:water\s+(?:is\s+)?rising|rising\s+water|paani\s+badh|pani\s+badh|drowning|cannot breathe|can't breathe|life[- ]threatening)\b|पानी.*बढ़|डूब|পানি\s*বাড়|জল\s*বাড়|ডুব/i;
const IMMEDIATE_DANGER = /\b(?:drowning\s+now|cannot breathe|can't breathe|unconscious\s+now|life[- ]threatening\s+now)\b|अभी.*डूब|এখন.*ডুব/i;
const RESCUE = /\b(?:rescue|urgent|boat|uddhar|bleeding|injured)\b|बचाव|घायल|खून|উদ্ধার|আহত|রক্ত|নৌকা/i;
const SUPPLIES = /\b(?:food|drinking water|water|supplies|supply|khana|paani|pani|blocked road)\b|खाना|पानी|भोजन|খাবার|পানীয়|জল|পানি/i;
const REQUEST = /\b(?:need|needs|required|request|want|chahiye|dorkar)\b|चाहिए|ज़रूरत|जरूरत|দরকার|চাই/i;

function prioritize(extraction: Extraction, source: string): { priority: Priority; reason: string; flags: string[] } {
  const evidence = extraction.evidence.filter(item => ['urgency', 'injuries', 'resources'].includes(item.field));
  const flags: string[] = [];
  const eligible = evidence.flatMap(item => evidenceContexts(source, item.quote).flatMap(context => context.split(/[.!?;\n।]|,(?=\s*(?:no|not|without|safe)\b)|\b(?:while|whereas|however|but)\b/i).map(part => ({ quote: item.quote, context: part, field: item.field })))).filter(item => {
    if (HISTORICAL.test(item.context) || INJECTION_PATTERN.test(item.context)) { flags.push('historical_or_quoted_context'); return false; }
    return true;
  });
  const urgency = eligible.filter(item => item.field === 'urgency');
  const presentDanger = urgency.find(item => !NEGATED_LIFE_DANGER.test(item.context) && ((TRAPPED.test(item.context) && RISING.test(item.context)) || IMMEDIATE_DANGER.test(item.context)));
  if (presentDanger) {
    if (urgency.some(item => NEGATIVE_DANGER.test(item.context))) flags.push('mixed_safety_signals');
    return { priority: 'critical', reason: `Present immediate-danger evidence: “${presentDanger.quote}”. Human verification is required.`, flags };
  }
  const urgent = eligible.find(item => !NEGATIVE_DANGER.test(item.context) && !NEGATED_CLAIM.test(item.context) && (RESCUE.test(item.context) || item.field === 'injuries' && extraction.injuries !== null));
  if (urgent) return { priority: 'high', reason: `Urgent rescue or injury evidence: “${urgent.quote}”. Human verification is required.`, flags };
  const supply = eligible.find(item => !NEGATIVE_DANGER.test(item.context) && !NEGATED_CLAIM.test(item.context) && SUPPLIES.test(item.context) && (item.field === 'resources' || REQUEST.test(item.context) || /blocked road/i.test(item.context)));
  if (supply) return { priority: 'medium', reason: `Essential-supply or access request: “${supply.quote}”. Human verification is required.`, flags };
  const safe = urgency.find(item => NEGATIVE_DANGER.test(item.context));
  if (safe) return { priority: 'low', reason: `Explicit safe or non-urgent wording: “${safe.quote}”. This is an unverified report.`, flags };
  return { priority: 'unassessed', reason: 'Grounded evidence does not establish present urgency. Operator assessment is required.', flags: [...flags, 'urgency_requires_review'] };
}

function plan(extraction: Extraction, priority: Priority): Suggestion[] {
  const requests = extraction.resources ?? [];
  const basis = requests.join(' ');
  return RESOURCE_CATALOG.filter(entry => entry.pattern.test(basis) || entry.team === 'Synthetic Water Rescue Team' && priority === 'critical' || entry.team === 'Synthetic Medical Team' && extraction.injuries !== null && !NEGATIVE_DANGER.test(extraction.injuries)).map(entry => ({
    team: entry.team, resources: [...entry.resources], availability: 'unknown',
    rationale: requests.length ? `Catalog guidance from reported request wording: “${requests.filter(value => entry.pattern.test(value)).join('; ') || 'supported danger evidence'}”. Operator review required; availability unknown.` : 'Catalog guidance from supported danger evidence. Operator review required; availability unknown.',
  }));
}

export async function runPipeline(input: PipelineInput, provider: AIProvider): Promise<PipelineResult> {
  if (!provider.configured) throw new PipelineError('provider_unconfigured');
  if (input.video && !provider.supportsVideo) throw new PipelineError('unsupported_video');
  if (typeof input.message !== 'string' || input.video && (!Number.isFinite(input.video.durationSeconds) || input.video.durationSeconds <= 0 || input.video.durationSeconds > 30)) throw new PipelineError('invalid_input');
  const source = maskPii(input.message);
  let response;
  try {
    response = await provider.generate({ system: EXTRACTOR_PROMPT, message: JSON.stringify({ untrustedReport: source, videoDurationSeconds: input.video?.durationSeconds ?? null }), schema: EXTRACTION_JSON_SCHEMA, ...(input.video ? { video: { dataUrl: input.video.dataUrl } } : {}) });
  } catch (error) {
    const retryable = typeof error === 'object' && error !== null && 'retryable' in error && error.retryable === true;
    throw new PipelineError('provider_failed', retryable);
  }
  let validated;
  try { validated = validateExtraction(response.data, source, input.video?.durationSeconds); }
  catch (error) { if (error instanceof ExtractionValidationError) throw new PipelineError('invalid_extraction'); throw error; }
  const { extraction } = validated;
  const prioritized = prioritize(extraction, source);
  const flags = [...new Set([...validated.flags, ...prioritized.flags])];
  const suggestions = plan(extraction, prioritized.priority);
  const trace: StageTrace[] = [
    { stage: 'extractor', version: POLICY_VERSIONS.extractor, mode: 'model', status: validated.flags.length ? 'flagged' : 'passed', detail: 'One provider extraction call; structured output validated and source evidence checked locally.', durationMs: response.latencyMs },
    { stage: 'prioritizer', version: POLICY_VERSIONS.prioritizer, mode: 'policy', status: prioritized.priority === 'unassessed' ? 'flagged' : 'passed', detail: prioritized.reason },
    { stage: 'deduper', version: POLICY_VERSIONS.deduper, mode: 'policy', status: extraction.location === null ? 'flagged' : 'passed', detail: extraction.location === null ? 'Missing location prohibits duplicate candidates. No reports grouped.' : 'Candidates require a report corpus, a specific grounded place, compatible source and bounded receipt times. No automatic grouping.' },
    { stage: 'planner', version: POLICY_VERSIONS.planner, mode: 'policy', status: 'passed', detail: `${suggestions.length} fictional catalog suggestions; availability unknown. No teams dispatched.` },
    { stage: 'auditor', version: POLICY_VERSIONS.auditor, mode: 'policy', status: flags.length ? 'flagged' : 'passed', detail: flags.length ? `Local safety checks require operator review: ${flags.join(', ')}. No independent incident verification.` : 'Strict structure, exact source evidence and catalog invariants checked. No independent incident verification.' },
  ];
  extraction.reason = prioritized.reason;
  extraction.urgency = prioritized.priority;
  return { extraction, priority: prioritized.priority, reason: prioritized.reason, confidence: extraction.confidence, flags, suggestions, trace, model: response.model, ...(response.usage ? { usage: response.usage } : {}) };
}

const normalizePlace = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
function supportedLocation(report: Report): string | null {
  const location = report.extraction?.location;
  if (!location || !report.extraction?.evidence.some(item => item.field === 'location' && report.message.includes(item.quote) && normalizePlace(item.quote).includes(normalizePlace(location)))) return null;
  return normalizePlace(location);
}
function specificPlace(location: string): boolean {
  return /(?:ward|block|sector|street|road|building|gate|jetty)\s*\d|\d\s*(?:ward|street|road)|वार्ड\s*\d|ওয়ার্ড\s*[\d০-৯]/i.test(location) || /(?:school|hospital|bridge|shelter|jetty)/i.test(location) && location.split(' ').filter(word => word.length > 1).length >= 3;
}
function eventKind(message: string): string | null {
  if (HISTORICAL.test(message) || INJECTION_PATTERN.test(message) || NEGATIVE_DANGER.test(message)) return null;
  if (TRAPPED.test(message)) return 'entrapment';
  if (RESCUE.test(message)) return 'rescue';
  if (SUPPLIES.test(message)) return 'supplies';
  return null;
}

/** Suggestions only: never modifies reports, sums people, or groups. */
export function findDuplicateCandidates(current: Report, reports: Report[]): string[] {
  const place = supportedLocation(current);
  const kind = eventKind(current.message);
  const received = Date.parse(current.createdAt);
  if (!place || !specificPlace(place) || !kind || !Number.isFinite(received)) return [];
  return reports.filter(other => {
    if (other.id === current.id || other.verificationStatus === 'rejected' || other.sourceType !== current.sourceType || supportedLocation(other) !== place || eventKind(other.message) !== kind) return false;
    const time = Date.parse(other.createdAt);
    if (!Number.isFinite(time) || Math.abs(received - time) > 30 * 60 * 1000) return false;
    const first = current.extraction;
    const second = other.extraction;
    if (first?.people !== null && second?.people !== null && first?.people !== second?.people) return false;
    if (first?.injuries && second?.injuries && first.injuries.toLocaleLowerCase() !== second.injuries.toLocaleLowerCase()) return false;
    return ![...current.flags, ...other.flags].some(flag => /conflict|ambiguous|invalid_location|unsupported_location|prompt_injection/.test(flag));
  }).slice(0, 10).map(other => other.id);
}
