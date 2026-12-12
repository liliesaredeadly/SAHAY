import {z} from 'zod';
import {NEED_DOMAINS, type NeedDomain} from '../../types/domain';

const capacity = z.number().int().min(0).max(1_000_000);
const notes = z.string().trim().min(3).max(2000);
export const resourceKinds = ['team','supply','equipment'] as const;
export const recordCapacity = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('create'), kind: z.enum(resourceKinds), name: z.string().trim().min(1).max(120),
    needDomain: z.enum(NEED_DOMAINS), base: z.string().trim().min(1).max(160),
    unit: z.string().trim().min(1).max(40), capacity, notes,
  }).strict(),
  z.object({mode: z.literal('update'), id: z.uuid(), version: z.number().int().positive(), capacity, notes}).strict(),
]);

export interface ResponseResource {
  id: string;
  name: string;
  kind: typeof resourceKinds[number];
  need_domain: NeedDomain;
  base: string;
  unit: string;
  capacity: number;
  reserved: number;
  available: number;
  version: number;
  checked_at: string;
}
export interface ResourcePlan {
  hasMore?:boolean;
  resources: ResponseResource[];
  reservations: {id: string; resource_id: string; need_id: string; name: string; unit: string; quantity: number; approved_at: string}[];
}
