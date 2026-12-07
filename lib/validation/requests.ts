import {z} from 'zod';
import {isOutputLanguage, isRegion} from '../languages/regions';
import {DISASTERS,NEED_DOMAINS} from '../../types/domain';
const note=z.string().trim().min(3).max(2000);
const optionalNote=z.preprocess(value=>value===''?undefined:value,note.optional());
export const languageFields = {
  region: z.string().refine(isRegion).nullish(),
  regionalLanguage: z.string().refine(isOutputLanguage).nullish(),
};
export const reportInput=z.object({text:z.string().max(12000).default(''),reportedLocation:z.string().trim().max(300).nullable().optional(),channel:z.enum(['web','bulk','simulation']).default('web'),idempotencyKey:z.uuid().optional(),...languageFields}).strict();
const needChange=z.object({id:z.preprocess(value=>value===''?undefined:value,z.uuid().optional()),domain:z.enum(NEED_DOMAINS),title:z.string().min(1).max(200),urgency:z.enum(['U0','U1','U2','U3','U4']).nullable(),explanation:z.string().max(2000)}).strict();
const changes=z.object({title:z.string().min(1).max(200).optional(),disasterDomain:z.enum(DISASTERS).nullable().optional(),severity:z.enum(['S0','S1','S2','S3','S4']).nullable().optional(),reportedLocation:z.string().trim().min(1).max(300).nullable().optional(),affectedPeople:z.number().int().min(0).max(1000000).nullable().optional(),injuries:z.string().max(1000).nullable().optional(),explanation:z.string().max(2000).optional(),latitude:z.number().min(-90).max(90).optional(),longitude:z.number().min(-180).max(180).optional(),needs:z.array(needChange).max(10).optional()}).strict();
export const reviewInput=z.object({version:z.number().int().positive(),action:z.enum(['confirm','edit','reject','mark_verification','verify_location','reopen']),changes:changes.optional(),notes:optionalNote}).strict().superRefine((v,c)=>{
 if(['edit','reject','reopen','verify_location'].includes(v.action)&&!v.notes)c.addIssue({code:'custom',message:'Human review notes are required.',path:['notes']});
 if(v.action==='verify_location'&&(!v.changes?.reportedLocation||v.changes.latitude===undefined||v.changes.longitude===undefined))c.addIssue({code:'custom',message:'Verified coordinates and a location label are required.',path:['changes']});
});
export const needInput=z.object({version:z.number().int().positive(),status:z.enum(['OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLUTION_PENDING','RESOLVED']),notes:optionalNote}).strict().superRefine((v,c)=>{if(v.status==='RESOLVED'&&!v.notes)c.addIssue({code:'custom',message:'Resolution notes are required.',path:['notes']})});
const mimes={image:['image/jpeg','image/png','image/webp'],video:['video/mp4','video/webm','video/ogg'],audio:['audio/webm','audio/ogg','audio/mpeg','audio/wav','audio/mp4']} as const;
export const mediaInput=z.object({reportId:z.uuid(),kind:z.enum(['image','video','audio']),filename:z.string().min(1).max(200),mime:z.string(),bytes:z.number().int().positive().max(25*1024*1024)}).strict().superRefine((v,c)=>{if(!(mimes[v.kind] as readonly string[]).includes(v.mime)||v.kind==='image'&&v.bytes>8*1024*1024)c.addIssue({code:'custom',message:'Unsupported attachment type or size.'});});
export const duplicateInput=z.object({version:z.number().int().positive(),canonicalId:z.uuid(),notes:note}).strict();
