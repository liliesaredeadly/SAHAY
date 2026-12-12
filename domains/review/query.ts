import {z} from 'zod';
import {NEED_DOMAINS} from '../../types/domain';
const day=z.iso.date();
export const queueQuerySchema=z.object({q:z.string().trim().max(200).optional(),filter:z.enum(['all','critical','verification','unassessed']).optional(),need:z.enum(NEED_DOMAINS).optional(),laneNeed:z.enum(NEED_DOMAINS).optional(),status:z.enum(['all','active','resolved','rejected']).optional(),from:day.optional(),to:day.optional(),verified:z.boolean().optional()}).strict().refine(v=>!v.from||!v.to||v.from<=v.to,{message:'The end date must follow the start date.'});
export type QueueQuery=z.infer<typeof queueQuerySchema>;
export function parseQueueQuery(params:URLSearchParams):QueueQuery {const value:Record<string,unknown>={};for(const key of ['q','filter','need','laneNeed','status','from','to']){const entry=params.get(key);if(entry)value[key]=entry;}if(params.has('verified'))value.verified=z.enum(['true','false']).parse(params.get('verified'))==='true';return queueQuerySchema.parse(value);}
export function queryParams(query:QueueQuery){const params=new URLSearchParams();for(const [key,value]of Object.entries(query))if(value!==undefined&&value!=='')params.set(key,String(value));return params;}
