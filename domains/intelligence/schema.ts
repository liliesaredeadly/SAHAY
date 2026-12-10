import { z } from 'zod';
import {sourceLanguagesSchema} from '../../packages/core/src/schema';
import { NEED_DOMAINS } from '../../types/domain';

export const evidenceSchema = z.object({ field: z.enum(['reportedLocation','affectedPeople','injuries','disaster','urgency','need','location','people','disputed_location','disputed_count','disputed_injuries']), quote: z.string().min(1).max(2000), source: z.enum(['text','transcript','image','video']), atSeconds: z.number().nullable(), confidence: z.number().min(0).max(1).nullable() }).strict();
export const intelligenceExtractionSchema = z.object({
  languages: sourceLanguagesSchema,
  reportedLocation: z.string().min(1).max(500).nullable(),
  affectedPeople: z.number().int().min(0).max(1_000_000).nullable(),
  peopleText: z.string().min(1).max(500).nullable(),
  injuries: z.string().min(1).max(1000).nullable(),
  confidence: z.number().min(0).max(1).nullable(),
  evidence: z.array(evidenceSchema).max(60),
  needs: z.array(z.object({ domain: z.enum(NEED_DOMAINS), confidence: z.number().min(0).max(1).nullable(), evidence: z.array(evidenceSchema).min(1).max(12) }).strict()).max(20),
  observations: z.array(z.object({ description: z.string().min(1).max(1000), frameIndex: z.number().int().min(0), atSeconds: z.number().nullable() }).strict()).max(24),
}).strict();
export const INTELLIGENCE_JSON_SCHEMA: Record<string, unknown> = z.toJSONSchema(intelligenceExtractionSchema);
export type ModelExtraction = z.infer<typeof intelligenceExtractionSchema>;
