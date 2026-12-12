import {z} from 'zod';
import {authenticated,requireStaff,checkOrigin,jsonBody,route,result,dbError,HttpError} from '../../../../lib/security/http';
import {maskPii} from '../../../../lib/security/pii';
const thresholds=z.object({S0:z.number().int().min(1).max(10080).optional(),S1:z.number().int().min(1).max(10080).optional(),S2:z.number().int().min(1).max(10080).optional(),S3:z.number().int().min(1).max(10080).optional(),S4:z.number().int().min(1).max(10080).optional(),unknown:z.number().int().min(1).max(10080).optional()}).strict();
const policy=z.object({thresholds,notes:z.string().trim().min(1).max(2000)}).strict();
export function GET(){return route(async()=>{const {db,profile}=await authenticated();requireStaff(profile);const {data,error}=await db.from('review_waiting_settings').select('thresholds,version,updated_at').single();dbError(error);return result({policy:data});});}
export function POST(request:Request){return route(async()=>{checkOrigin(request);const {db,profile}=await authenticated();if(profile.role!=='administrator')throw new HttpError(403,'Administrator access is required.');const value=await jsonBody(request,policy);const {data,error}=await db.rpc('save_review_waiting_policy',{p_thresholds:value.thresholds,p_notes:maskPii(value.notes)});dbError(error);return result({policy:data});});}
