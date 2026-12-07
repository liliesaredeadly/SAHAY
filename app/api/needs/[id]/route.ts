import {z} from 'zod';
import {authenticated,operator,route,result,dbError,checkOrigin,jsonBody} from '../../../../lib/security/http';
import {needInput} from '../../../../lib/validation/requests';
import {maskPii} from '../../../../packages/core/src/pipeline';
export function POST(request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{checkOrigin(request);const {db,profile}=await authenticated();operator(profile);const id=z.uuid().parse((await context.params).id);const input=await jsonBody(request,needInput);const {data,error}=await db.rpc('transition_need',{p_need_id:id,p_version:input.version,p_status:input.status,p_notes:input.notes?maskPii(input.notes):null});dbError(error);return result({need:data});});}
