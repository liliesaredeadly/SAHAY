import {z} from 'zod';
import {isDatabaseText} from '../../lib/security/database-text';
const mimes={image:['image/jpeg','image/png','image/webp'],video:['video/mp4','video/webm','video/ogg'],audio:['audio/webm','audio/ogg','audio/mpeg','audio/wav','audio/x-wav','audio/mp4']} as const;
export const mediaInput=z.object({reportId:z.uuid(),submissionKey:z.uuid().optional(),kind:z.enum(['image','video','audio']),filename:z.string().min(1).max(200).refine(isDatabaseText,'Remove invalid filename characters before sending.'),mime:z.string(),bytes:z.number().int().positive().max(25*1024*1024)}).strict().superRefine((v,c)=>{if(!(mimes[v.kind] as readonly string[]).includes(v.mime)||v.kind==='image'&&v.bytes>8*1024*1024)c.addIssue({code:'custom',message:'Unsupported attachment type or size.'});});
