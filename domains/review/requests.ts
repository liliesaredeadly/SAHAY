import {z} from 'zod';
import {DISASTERS, NEED_DOMAINS} from '../../types/domain';
const note=z.string().trim().min(3).max(2000);
const optionalNote=z.preprocess(value=>value===''?undefined:value,note.optional());
const needChange=z.object({id:z.preprocess(value=>value===''?undefined:value,z.uuid().optional()),domain:z.enum(NEED_DOMAINS),title:z.string().min(1).max(200),urgency:z.enum(['U0','U1','U2','U3','U4']).nullable(),explanation:z.string().max(2000)}).strict();
const changes=z.object({needId:z.uuid().optional(),resourceId:z.uuid().optional(),quantity:z.number().int().min(1).max(1000000).optional(),reservationId:z.uuid().optional(),title:z.string().min(1).max(200).optional(),disasterDomain:z.enum(DISASTERS).nullable().optional(),severity:z.enum(['S0','S1','S2','S3','S4']).nullable().optional(),reportedLocation:z.string().trim().min(1).max(300).nullable().optional(),affectedPeople:z.number().int().min(0).max(1000000).nullable().optional(),injuries:z.string().max(1000).nullable().optional(),explanation:z.string().max(2000).optional(),latitude:z.number().min(-90).max(90).optional(),longitude:z.number().min(-180).max(180).optional(),needs:z.array(needChange).max(10).optional()}).strict();
export const reviewInput=z.object({version:z.number().int().positive(),action:z.enum(['confirm','edit','reject','mark_verification','verify_location','reopen','approve_resource','release_resource','start_response','escalate']),changes:changes.optional(),notes:optionalNote}).strict().superRefine((v,c)=>{
 if(['edit','reject','reopen','verify_location','approve_resource','release_resource','start_response','escalate'].includes(v.action)&&!v.notes)c.addIssue({code:'custom',message:'Human review notes are required.',path:['notes']});
 if(v.action==='approve_resource'&&(!v.changes?.needId||!v.changes.resourceId||!v.changes.quantity))c.addIssue({code:'custom',message:'Choose a resource, need and quantity.',path:['changes']});
 if(v.action==='release_resource'&&!v.changes?.reservationId)c.addIssue({code:'custom',message:'Choose an active reservation.',path:['changes']});
 if(v.action==='verify_location'&&(!v.changes?.reportedLocation||v.changes.latitude===undefined||v.changes.longitude===undefined))c.addIssue({code:'custom',message:'Verified coordinates and a location label are required.',path:['changes']});
});
export const needInput=z.object({version:z.number().int().positive(),status:z.enum(['OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLUTION_PENDING','RESOLVED']),notes:optionalNote}).strict().superRefine((v,c)=>{if(v.status==='RESOLVED'&&!v.notes)c.addIssue({code:'custom',message:'Resolution notes are required.',path:['notes']})});
export const duplicateInput=z.object({version:z.number().int().positive(),canonicalId:z.uuid(),notes:note}).strict();
