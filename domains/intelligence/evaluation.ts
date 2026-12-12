import type {IntelligenceResult} from './types';
import type {DisasterDomain, NeedDomain, Severity, Urgency} from '../../types/domain';
import {queueRank} from '../../hooks/incident-feed';

export interface LabelledFixture {
  id: string; text: string; location: string | null;
  expected: {location: string | null; people: number | null; injuries: string | null; disaster: DisasterDomain | null;
    needs: NeedDomain[]; urgencies?: Partial<Record<NeedDomain,Urgency | null>>; severity: Severity | null};
  duplicates: string[];
}

const equal = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string'
  ? a.trim().normalize('NFKC').toLowerCase() === b.trim().normalize('NFKC').toLowerCase() : a === b;
const ratio = (n: number, d: number) => d ? n/d : null;
const priorityTiers = ['Critical','Critical','High','Medium','Low'] as const;
export const EVALUATION_MEASUREMENT_VERSION='2.0.0';

export function measure(fixtures: LabelledFixture[], outputs: IntelligenceResult[], duplicates: string[][], elapsedMs?: number[]) {
  if (!fixtures.length || fixtures.length !== outputs.length || fixtures.length !== duplicates.length)
    throw Error('Every labelled case needs a recorded output.');
  if (elapsedMs && (elapsedMs.length !== fixtures.length || elapsedMs.some(ms => !Number.isFinite(ms) || ms < 0)))
    throw Error('Processing durations must cover every recorded case.');
  let facts = 0, positiveFacts = 0, recalledFacts = 0, classes = 0, urgencies = 0, verification = 0, asserted = 0, unsupported = 0;
  let tp = 0, fp = 0, fn = 0, priorityMatches = 0, criticalCases = 0, noncriticalCases = 0, falseEscalations = 0, missed = 0;
  let immediateCases=0,missedImmediate=0;
  fixtures.forEach((fixture, index) => {
    const output = outputs[index], label = fixture.expected;
    const pairs = [[output.reportedLocation, label.location], [output.affectedPeople, label.people], [output.injuries, label.injuries]];
    for (const [actual, expected] of pairs) {
      if (equal(actual, expected)) facts++;
      if (expected !== null) { positiveFacts++; if (equal(actual, expected)) recalledFacts++; }
      if (actual !== null) { asserted++; if (!equal(actual, expected)) unsupported++; }
    }
    const needSet = [...new Set(output.needs.map(need => need.domain))].sort();
    if (equal(output.disasterDomain,label.disaster) && JSON.stringify(needSet) === JSON.stringify([...label.needs].sort())) classes++;
    if (output.severity === label.severity && Object.entries(label.urgencies ?? {}).every(([domain, urgency]) => output.needs.find(n => n.domain === domain)?.urgency === urgency)) urgencies++;
    const labelledNeeds = label.needs.map(domain => ({urgency:label.urgencies?.[domain] ?? null}));
    const expectedRank=queueRank({severity:label.severity,needs:labelledNeeds}),actualRank=queueRank(output);
    const expectedTier = priorityTiers[expectedRank];
    const actualTier = priorityTiers[actualRank];
    if(expectedRank===0){immediateCases++;if(actualRank!==0)missedImmediate++;}
    if (expectedTier !== undefined) {
      if (actualTier === expectedTier) priorityMatches++;
      if (expectedTier === 'Critical') { criticalCases++; if (actualTier !== 'Critical') missed++; }
      else { noncriticalCases++; if (actualTier === 'Critical') falseEscalations++; }
    }
    if (output.flags.includes('manual_verification_required')) verification++;
    const proposed = new Set(duplicates[index]), expected = new Set(fixture.duplicates);
    for (const id of proposed) { if (expected.has(id)) tp++; else fp++; }
    for (const id of expected) if (!proposed.has(id)) fn++;
  });
  const times = [...(elapsedMs ?? [])].sort((a,b) => a-b);
  const percentile = (p: number) => times.length ? times[Math.ceil(p * times.length)-1] : null;
  const count = fixtures.length, knownPriorities = criticalCases + noncriticalCases;
  return {
    extractionAccuracy: ratio(facts,count*3), nonNullFactRecall:ratio(recalledFacts,positiveFacts), classificationAccuracy: ratio(classes,count),
    urgencyAccuracy: ratio(urgencies,count), verificationRate: ratio(verification,count),
    duplicatePrecision: ratio(tp,tp+fp), duplicateRecall: ratio(tp,tp+fn), unsupportedClaimRate: ratio(unsupported,asserted),
    priorityAgreement: ratio(priorityMatches,knownPriorities), falseEscalationRate: ratio(falseEscalations,noncriticalCases),
    criticalMissRate: ratio(missed,criticalCases),immediateDangerMissRate:ratio(missedImmediate,immediateCases), processingP50Ms: percentile(.50), processingP95Ms: percentile(.95),
    denominators: {
      extractionAccuracy: count*3,nonNullFactRecall:positiveFacts, classificationAccuracy: count, urgencyAccuracy: count, verificationRate: count,
      duplicatePrecision: tp+fp, duplicateRecall: tp+fn, unsupportedClaimRate: asserted, priorityAgreement: knownPriorities,
      falseEscalationRate: noncriticalCases, criticalMissRate: criticalCases,immediateDangerMissRate:immediateCases, processingP50Ms: times.length, processingP95Ms: times.length,
    },
  };
}

export type MetricKey = Exclude<keyof ReturnType<typeof measure>, 'denominators'>;
export interface EvaluationRecord {
  status: 'evaluated' | 'not_evaluated' | 'unavailable';
  dataset: null | {name:string; version:string; samples:number; provenance:string};
  metrics: Partial<Record<MetricKey,number|null>>;
  denominators?: Partial<Record<MetricKey,number>>;
  provider?:string; model?:string; runAt?:string; note:string;
  versions?: Record<string,string>;
  measurementVersion?:string;
}
