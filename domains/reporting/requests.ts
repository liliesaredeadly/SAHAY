import {z} from 'zod';
import {isOutputLanguage, isRegion} from './regions';
import {MAX_BULK_REPORTS, MAX_REPORT_CHARACTERS} from './limits';
import {isDatabaseText} from '../../lib/security/database-text';

const languageFields = {
  region: z.string().refine(isRegion).nullish(),
  regionalLanguage: z.string().refine(isOutputLanguage).nullish(),
};

export const reportInput = z.object({
  text: z.string().max(MAX_REPORT_CHARACTERS).refine(isDatabaseText,'Remove invalid text characters before sending.').default(''),
  reportedLocation: z.string().max(300).refine(isDatabaseText,'Remove invalid place characters before sending.').nullable().optional(),
  channel: z.enum(['web', 'bulk', 'simulation']).default('web'),
  idempotencyKey: z.uuid().optional(),
  ...languageFields,
}).strict();

export const bulkReportInput = z.object({
  ...languageFields,
  messages: z.array(z.unknown()).min(1).max(MAX_BULK_REPORTS),
}).strict();
