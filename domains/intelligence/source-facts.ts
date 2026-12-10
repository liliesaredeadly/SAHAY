import {ambiguousCount, countsIn, INJECTION_PATTERN} from '../../packages/core/src/schema';
import type {Evidence} from '../../types/domain';
import {HISTORICAL,SCENARIO} from './policies';
import type {IntelligenceResult} from './types';

type Fields = NonNullable<IntelligenceResult['fieldAssessments']>;
type Field = keyof Fields;

export function unknownFields(): Fields {
  const unknown = () => ({status: 'unassessed' as const, confidence: null, evidence: []});
  return {reportedLocation: unknown(), affectedPeople: unknown(), injuries: unknown()};
}

export function sourceStatements(text: string, transcript: string): Evidence[] {
  return ([['text',text],['transcript',transcript]] as const).flatMap(([source, body]) =>
    (SCENARIO.test(body) || INJECTION_PATTERN.test(body) ? [] : body.split(/[.!?;\n।]+/u)).map(line => line.trim()).filter(quote =>
      quote && quote.length <= 2000 && !INJECTION_PATTERN.test(quote) && !HISTORICAL.test(quote)
    ).map(quote => ({field: 'urgency', source, quote, atSeconds: null, confidence: null})));
}

// Check other source statements as well as the excerpts chosen by the model.
// Different groups, corrections or estimates can all invalidate an exact total.
export function countConflict(statements: Evidence[]) {
  const evidence = statements.filter(item => countsIn(item.quote).length);
  const values = new Set(evidence.flatMap(item => countsIn(item.quote)));
  if (values.size > 1) return {flag: 'conflicting_people_evidence', evidence};
  if (evidence.some(item => ambiguousCount(item.quote))) return {flag: 'ambiguous_people_count', evidence};
  return null;
}

export function injuryConflict(statements: Evidence[]): Evidence[] {
  const denied = /\b(?:no (?:one (?:is |was )?)?(?:injur\w*|hurt)|nobody (?:is |was )?(?:injured|hurt)|koi ghayal nahi|keu ahoto (?:nei|noy))\b|(?:कोई\s*)?घायल\s*नहीं|কেউ\s*আহত\s*(?:নেই|নয়)/i;
  const present = /\b(?:injured|broken leg|fracture|bleeding|ghayal|ahoto)\b|घायल|खून\s*बह|আহত|রক্তপাত/i;
  const negative = statements.filter(item => denied.test(item.quote));
  const positive = statements.filter(item => !denied.test(item.quote) && present.test(item.quote) && !/\b(?:not|no|without)\b|नहीं|নেই/i.test(item.quote));
  return negative.length && positive.length ? [...negative,...positive] : [];
}

export function assessField(value: string | number | null, proposed: string | number | null, evidence: Evidence[], conflicts: Evidence[]): Fields[Field] {
  if (conflicts.length) return {status:'conflicting', confidence:null, evidence:conflicts};
  if (value === null) return {status: proposed === null ? 'missing' : 'unsupported', confidence:null, evidence:[]};
  const scores = evidence.flatMap(item => item.confidence == null ? [] : [item.confidence]);
  return {status:'reported', confidence: scores.length ? Math.min(...scores) : null, evidence};
}
