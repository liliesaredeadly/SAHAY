import {z} from 'zod';
import {authenticated,operator,route,result,dbError,checkOrigin,jsonBody} from '../../../../../lib/security/http';
import {duplicateInput} from '../../../../../lib/validation/requests';
import {maskPii} from '../../../../../packages/core/src/pipeline';
export function POST(request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{checkOrigin(request);const {db,profile}=await authenticated();operator(profile);const id=z.uuid().parse((await context.params).id);const input=await jsonBody(request,duplicateInput);const {data,error}=await db.rpc('link_duplicate',{p_incident_id:id,p_canonical_id:input.canonicalId,p_version:input.version,p_notes:maskPii(input.notes)});dbError(error);return result(data);});}
