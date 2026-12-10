import {z} from 'zod';

const count = z.number().int().nonnegative();
const time = z.iso.datetime({offset:true});
export const processingOverview = z.object({
  observedAt: time,
  queue: z.object({pending: count.optional(), waiting_upload: count.optional(), processing: count.optional(),
    done: count.optional(), failed: count.optional()}),
  completed: count, failed: count, reclaimed: count, recovered: count, recoverySample: count,
  p95Millis: count.nullable(), inferenceP95Millis: count.nullable(), assessments: count, fallbacks: count, reservedCalls: count,
  workers: count, configuredWorkers: count, lastPulse: time.nullable(),
  reviewed: count, agreed: count, reviewedCritical: count, missedCritical: count, falseEscalations: count,
  deadLetters: z.array(z.object({id:z.uuid(), incidentId:z.uuid(), generation:count, runAttempt:count, updatedAt:time})).max(20),
  events: z.array(z.object({id:count, jobId:z.uuid(), event:z.enum(['queued','waiting_upload','claimed','reclaimed','requeued','completed','failed']),
    generation:count, at:time})).max(20),
});
export type ProcessingOverview = z.infer<typeof processingOverview>;
export const retryCommand = z.object({jobId:z.uuid(), generation:count}).strict();
