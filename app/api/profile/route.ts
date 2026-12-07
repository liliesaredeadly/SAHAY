import {z} from 'zod';
import {authenticated,route,result,dbError,checkOrigin,jsonBody} from '../../../lib/security/http';
import {maskPii} from '../../../packages/core/src/pipeline';
export function POST(request:Request){return route(async()=>{checkOrigin(request);const {db}=await authenticated();const {displayName}=await jsonBody(request,z.object({displayName:z.string().trim().min(1).max(80)}).strict());const {data,error}=await db.rpc('update_profile',{p_display_name:maskPii(displayName)});dbError(error);return result({profile:data});});}
