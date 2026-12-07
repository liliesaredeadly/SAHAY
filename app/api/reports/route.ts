import {randomUUID} from 'node:crypto';
import {authenticated,route,result,dbError,checkOrigin,jsonBody} from '../../../lib/security/http';
import {reportInput} from '../../../lib/validation/requests';
import {maskPii} from '../../../packages/core/src/pipeline';
export function POST(request:Request){return route(async()=>{checkOrigin(request);const {db}=await authenticated();const input=await jsonBody(request,reportInput);const {data,error}=await db.rpc('submit_localized_report',{p_region:input.region??null,p_regional_language:input.regionalLanguage??null,p_text:maskPii(input.text),p_location:input.reportedLocation?maskPii(input.reportedLocation):null,p_channel:input.channel,p_idempotency_key:input.idempotencyKey??randomUUID()});dbError(error);return result(data,202);});}
