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
  readiness:z.object({
    budget:z.object({limit:z.number().int().min(1).max(25).nullable(),remaining:count.nullable(),exhausted:z.boolean().nullable(),consistent:z.boolean(),configuredWorkers:count}),
    oldestPendingAt:time.nullable(),oldestWaitingUploadAt:time.nullable(),
    storage:z.object({chargedBytes:count,chargedObjects:count,cleanupPending:count,unconfirmedCancelled:count,unconfirmedBytes:count,
      globalLimitBytes:count,accountLimitBytes:count}).optional(),
    services:z.array(z.object({service:z.enum(['provider','storage','weather']),status:z.enum(['healthy','unavailable','unknown']),
      checkedAt:time.nullable(),code:z.enum(['OK','HTTP_ERROR','NETWORK_ERROR','INVALID_RESPONSE','TIMEOUT','RATE_LIMITED']).nullable(),successes:count,failures:count})).max(3),
  }).optional(),
  web:z.object({since:time,observedAt:time,requests:count,failures:count,serverFailures:count,authenticationFailures:count,
    errorRate:z.number().min(0).max(1).nullable(),p95Millis:count.nullable(),scope:z.string().max(200)}).optional(),
});
export type ProcessingOverview = z.infer<typeof processingOverview>;
export const retryCommand = z.object({jobId:z.uuid(), generation:count}).strict();
