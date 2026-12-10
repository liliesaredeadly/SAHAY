import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {result} from '../../../lib/security/http';
import type {EvaluationRecord, MetricKey} from '../../../domains/intelligence/evaluation';

const rate = z.number().min(0).max(1).nullable();
const duration = z.number().nonnegative().nullable();
const metricShape = {
  extractionAccuracy:rate,classificationAccuracy:rate,urgencyAccuracy:rate,verificationRate:rate,
  duplicatePrecision:rate,duplicateRecall:rate,unsupportedClaimRate:rate,
  priorityAgreement:rate.optional(),falseEscalationRate:rate.optional(),criticalMissRate:rate.optional(),
  processingP50Ms:duration.optional(),processingP95Ms:duration.optional(),
} satisfies Record<MetricKey,z.ZodType>;
const evaluation = z.object({
  status:z.literal('evaluated'),
  dataset:z.object({name:z.string(),version:z.string(),samples:z.number().int().positive(),provenance:z.string()}),
  metrics:z.object(metricShape),denominators:z.partialRecord(z.enum(Object.keys(metricShape) as [MetricKey,...MetricKey[]]),z.number().int().nonnegative()).optional(),
  provider:z.string().optional(),model:z.string().optional(),runAt:z.iso.datetime().optional(),
  versions:z.record(z.string(),z.string()).optional(),note:z.string(),
});
export async function GET() {
  try { return result(evaluation.parse(JSON.parse(await readFile('eval/results.json','utf8')))); }
  catch (error) {
    const missing = (error as NodeJS.ErrnoException)?.code === 'ENOENT';
    return result({
      status:missing ? 'not_evaluated' : 'unavailable', dataset:null,
      metrics:Object.fromEntries(Object.keys(metricShape).map(key=>[key,null])),
      note:missing ? 'No model evaluation has been recorded. The development set uses synthetic reports.' : 'The recorded evaluation could not be read or validated.',
    } satisfies EvaluationRecord);
  }
}
