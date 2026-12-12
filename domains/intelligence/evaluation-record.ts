import {z} from 'zod';
import type {MetricKey} from './evaluation';
const rate=z.number().min(0).max(1).nullable(),duration=z.number().nonnegative().nullable();
export const metricShape={extractionAccuracy:rate,classificationAccuracy:rate,urgencyAccuracy:rate,verificationRate:rate,
 duplicatePrecision:rate,duplicateRecall:rate,unsupportedClaimRate:rate,priorityAgreement:rate.optional(),falseEscalationRate:rate.optional(),
 criticalMissRate:rate.optional(),nonNullFactRecall:rate.optional(),immediateDangerMissRate:rate.optional(),processingP50Ms:duration.optional(),processingP95Ms:duration.optional()} satisfies Record<MetricKey,z.ZodType>;
/** Unknown fields are stripped before an artifact or public response is produced. */
export const publicEvaluation=z.object({status:z.literal('evaluated'),executionMode:z.literal('live_metered').optional(),
 dataset:z.object({name:z.string().max(500),version:z.string().max(100),samples:z.number().int().positive(),provenance:z.string().max(2000)}),
 metrics:z.object(metricShape),denominators:z.partialRecord(z.enum(Object.keys(metricShape) as [MetricKey,...MetricKey[]]),z.number().int().nonnegative()).optional(),
 provider:z.string().max(100).optional(),model:z.string().max(500).optional(),runAt:z.iso.datetime().optional(),
 versions:z.record(z.string().max(100),z.string().max(500)).optional(),measurementVersion:z.string().min(1).max(100).optional(),note:z.string().max(4000)});
