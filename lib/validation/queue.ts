import {z} from 'zod';
const cursorSchema=z.object({id:z.uuid(),status:z.enum(['active','rejected','resolved']),queue_rank:z.number().int().min(0).max(5),created_at:z.iso.datetime({offset:true})}).strict();
type QueueCursor=z.infer<typeof cursorSchema>;
export function encodeQueueCursor(row:unknown){const value=cursorSchema.parse(row);return Buffer.from(JSON.stringify(value)).toString('base64url');}
export function decodeQueueCursor(cursor:string){try{z.string().max(1000).regex(/^[\w-]+$/).parse(cursor);return cursorSchema.parse(JSON.parse(Buffer.from(cursor,'base64url').toString('utf8')));}catch{throw new z.ZodError([{code:'custom',path:['cursor'],message:'Invalid queue cursor.'}]);}}
export function queueContinuation(cursor:QueueCursor){const {status,queue_rank:rank,created_at:at,id}=cursor;return [`status.gt.${status}`,`and(status.eq.${status},queue_rank.gt.${rank})`,`and(status.eq.${status},queue_rank.eq.${rank},or(created_at.lt.${at},and(created_at.eq.${at},id.lt.${id})))`].join(',');}
