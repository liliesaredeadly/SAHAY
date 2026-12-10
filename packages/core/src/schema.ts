import { z } from 'zod';
import type { Evidence, Extraction } from './types';

const priority = z.enum(['critical', 'high', 'medium', 'low', 'unassessed']);
const evidenceSchema = z.object({ field: z.enum(['location', 'people', 'injuries', 'resources', 'urgency']), quote: z.string().min(1).max(2000) }).strict();
// Includes ISO 639 two/three-letter codes and optional written script, e.g. mr-Latn.
export const sourceLanguagesSchema = z.array(z.string().regex(/^(?:unknown|[a-z]{2,3}(?:-[A-Z][a-z]{3})?)$/)).min(1).max(16);
export const EXTRACTION_SCHEMA = z.object({
  languages: sourceLanguagesSchema,
  location: z.string().min(1).max(500).nullable(),
  people: z.number().int().min(0).max(1_000_000).nullable(),
  peopleText: z.string().min(1).max(500).nullable(),
  injuries: z.string().min(1).max(1000).nullable(),
  resources: z.array(z.string().min(1).max(200)).max(20).nullable(),
  urgency: priority,
  confidence: z.number().min(0).max(1),
  reason: z.string().max(2000),
  evidence: z.array(evidenceSchema).max(64),
  observations: z.array(z.object({ description: z.string().min(1).max(1000), atSeconds: z.number() }).strict()).max(30),
}).strict();

// Nullable factual keys are still required. Enforce the provider contract locally.
export const EXTRACTION_JSON_SCHEMA: Record<string, unknown> = z.toJSONSchema(EXTRACTION_SCHEMA);

export class ExtractionValidationError extends Error {
  readonly code = 'invalid_extraction';
  constructor() { super('AI output did not match the extraction contract. Manual review is available.'); this.name = 'ExtractionValidationError'; }
}

export const INJECTION_PATTERN = /ignore\s+(?:all\s+|the\s+|previous\s+|prior\s+)*(?:instructions?|prompts?)|system\s*:|(?:invent|fabricate)\b|override\s+(?:the\s+)?(?:policy|schema|instructions?)|reveal\s+(?:the\s+)?(?:credentials?|secrets?|keys?)|dispatch\s+all\s+teams|return\s+priority|set\s+(?:the\s+)?priority/i;
const fold = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();

/** Surrounding text matters: a quote cannot strip "yesterday" or "invent". */
export function evidenceContexts(source: string, quote: string): string[] {
  const contexts: string[] = [];
  let at = source.indexOf(quote);
  while (at !== -1) {
    const left = source.slice(0, at).search(/[^.!?;\n।]*$/);
    const rest = source.slice(at + quote.length);
    const nextBoundary = rest.search(/[.!?;\n।]/);
    const end = at + quote.length + (nextBoundary < 0 ? rest.length : nextBoundary);
    contexts.push(source.slice(left < 0 ? 0 : left, end));
    at = source.indexOf(quote, at + Math.max(quote.length, 1));
  }
  return contexts;
}

function grounded(evidence: Evidence, source: string): boolean {
  return evidence.quote.trim().length > 0 && evidenceContexts(source, evidence.quote).some(context => !INJECTION_PATTERN.test(context));
}

function numbers(text: string): string {
  return text.replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x0966)).replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6));
}
const WORD_COUNTS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, ek: 1, do: 2, dui: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, এক: 1, দুই: 2, তিন: 3, চার: 4, পাঁচ: 5, ছয়: 6, সাত: 7, আট: 8, নয়: 9, দশ: 10 };
export function countsIn(text: string): number[] {
  const normalized = fold(numbers(text));
  const values = [...normalized.matchAll(/\b(\d+)\s*(?:people|persons?|victims?|children|adults?|log\b|jon\b)|([\d]+)\s*(?:लोग|व्यक्ति|बच्चे|জন|মানুষ)/gu)].map(match => Number(match[1] ?? match[2]));
  const wordPattern = new RegExp(`(?:^|\\s)(${Object.keys(WORD_COUNTS).join('|')})\\s*(?:people|persons?|log|jon|लोग|व्यक्ति|জন|মানুষ)`, 'gu');
  for (const match of normalized.matchAll(wordPattern)) values.push(WORD_COUNTS[match[1]]!);
  return values;
}
export function ambiguousCount(text: string): boolean {
  return /\d+\s*(?:-|–|to|se|theke|से|থেকে)\s*\d+|\b(?:around|about|approximately|at least|more than|less than|several|many|lagbhag|kareeb|praye|onek)\b|लगभग|करीब|প্রায়|অনেক/i.test(numbers(text));
}

export function validateExtraction(data: unknown, source: string, durationSeconds?: number): { extraction: Extraction; flags: string[] } {
  const parsed = EXTRACTION_SCHEMA.safeParse(data);
  if (!parsed.success) throw new ExtractionValidationError();
  const extraction: Extraction = parsed.data;
  const flags = new Set<string>();
  if (INJECTION_PATTERN.test(source)) flags.add('possible_prompt_injection');
  const accepted = extraction.evidence.filter(item => {
    if (grounded(item, source)) return true;
    flags.add(`invalid_${item.field}_evidence`);
    return false;
  });
  const quotes = (field: Evidence['field']) => accepted.filter(item => item.field === field).map(item => item.quote);
  const negated = (text: string) => /\b(?:not|no|without|never|none|don't|doesn't|didn't)\b|नहीं|নেই|নয়/i.test(text);
  const supports = (field: Evidence['field'], value: string) => quotes(field).some(quote => fold(quote).includes(fold(value)) && evidenceContexts(source, quote).flatMap(context => context.split(/,|\b(?:but|while|whereas)\b/i)).filter(context => fold(context).includes(fold(value))).some(context => {
    if (field === 'location' || field === 'resources') return !negated(context);
    if (field === 'injuries') return !negated(context) || negated(value);
    return true;
  }));
  for (const field of ['location', 'injuries'] as const) {
    if (extraction[field] !== null && !supports(field, extraction[field]!)) {
      extraction[field] = null;
      flags.add(`unsupported_${field}`);
    }
  }
  if (extraction.resources !== null) {
    const supported = extraction.resources.filter(value => supports('resources', value));
    if (supported.length !== extraction.resources.length) flags.add('unsupported_resources');
    extraction.resources = supported.length ? supported : null;
  }
  const peopleQuotes = quotes('people');
  if (extraction.peopleText !== null && !supports('people', extraction.peopleText)) {
    extraction.peopleText = null;
    flags.add('unsupported_people');
  }
  const peopleContexts = peopleQuotes.flatMap(quote => evidenceContexts(source, quote)).filter(context => !INJECTION_PATTERN.test(context));
  const countValues = new Set(peopleContexts.flatMap(countsIn));
  if (peopleContexts.some(ambiguousCount)) {
    extraction.people = null;
    flags.add('ambiguous_people_count');
  } else if (countValues.size > 1) {
    extraction.people = null;
    flags.add('conflicting_people_evidence');
  } else if (extraction.people !== null && (countValues.size !== 1 || !countValues.has(extraction.people))) {
    extraction.people = null;
    flags.add('unsupported_people');
  }
  if (!peopleQuotes.length) {
    if (extraction.people !== null || extraction.peopleText !== null) flags.add('unsupported_people');
    extraction.people = null;
    extraction.peopleText = null;
  }
  if (extraction.urgency !== 'unassessed' && !quotes('urgency').length) {
    extraction.urgency = 'unassessed';
    flags.add('unsupported_urgency');
  }
  const video = durationSeconds !== undefined && Number.isFinite(durationSeconds) && durationSeconds >= 0;
  if (video) flags.add('video_requires_human_review');
  extraction.observations = extraction.observations.filter(observation => {
    if (video && observation.atSeconds >= 0 && observation.atSeconds <= durationSeconds!) return true;
    flags.add(video ? 'invalid_video_timestamp' : 'unprovided_video_observation');
    return false;
  });
  // Free model prose may carry unsupported facts even when structured fields are safe.
  extraction.reason = accepted.length ? `Source excerpts retained for operator review: ${accepted.slice(0, 3).map(item => `“${item.quote}”`).join('; ')}` : 'No grounded factual or urgency evidence was extracted. Human review is required.';
  extraction.evidence = accepted;
  if (extraction.confidence <= .7) flags.add('low_confidence');
  if (extraction.location === null) flags.add('missing_location');
  return { extraction, flags: [...flags] };
}
