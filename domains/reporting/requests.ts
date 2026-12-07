import {z} from 'zod';
import {isOutputLanguage, isRegion} from './regions';

const languageFields = {
  region: z.string().refine(isRegion).nullish(),
  regionalLanguage: z.string().refine(isOutputLanguage).nullish(),
};

export const reportInput = z.object({
  text: z.string().max(12_000).default(''),
  reportedLocation: z.string().trim().max(300).nullable().optional(),
  channel: z.enum(['web', 'bulk', 'simulation']).default('web'),
  idempotencyKey: z.uuid().optional(),
  ...languageFields,
}).strict();

export const bulkReportInput = z.object({
  ...languageFields,
  messages: z.array(z.unknown()).min(1).max(100),
}).strict();
