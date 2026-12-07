import {authenticated,route,result,dbError,checkOrigin,jsonBody} from '../../../lib/security/http';
import {mediaInput} from '../../../lib/validation/requests';
import {maskPii} from '../../../packages/core/src/pipeline';
export function POST(request:Request){return route(async()=>{checkOrigin(request);const {db}=await authenticated();const input=await jsonBody(request,mediaInput);const {data,error}=await db.rpc('register_media',{p_report_id:input.reportId,p_kind:input.kind,p_filename:maskPii(input.filename.replace(/[\\/\x00-\x1f]/g,'_')),p_mime:input.mime,p_bytes:input.bytes});dbError(error);return result(data,201);});}
