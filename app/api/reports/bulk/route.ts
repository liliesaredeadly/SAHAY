import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {authenticated,operator,route,result,dbError,checkOrigin,jsonBody} from '../../../../lib/security/http';
import {reportInput,languageFields} from '../../../../lib/validation/requests';
import {maskPii} from '../../../../packages/core/src/pipeline';
import {bulkItemKey} from '../../../../lib/security/idempotency';
export function POST(request:Request){return route(async()=>{
 checkOrigin(request);const {db,profile}=await authenticated();operator(profile);
 const batch=z.uuid().parse(request.headers.get('Idempotency-Key')??randomUUID());
 const {messages,region,regionalLanguage}=await jsonBody(request,z.object({...languageFields,messages:z.array(z.unknown()).min(1).max(100)}).strict());
 const reports:{index:number;text:string;idempotency_key:string;region?:string|null;regional_language?:string|null}[]=[],errors:{index:number;error:string}[]=[];
 messages.forEach((message,index)=>{const checked=reportInput.safeParse({text:message,channel:'bulk'});if(!checked.success||!checked.data.text.trim()){errors.push({index,error:'Use a nonempty message of at most 12,000 characters.'});return;}const text=maskPii(checked.data.text);reports.push({index,text,region,regional_language:regionalLanguage,idempotency_key:bulkItemKey(batch,index,text)});});
 if(!reports.length)return result({accepted:[],errors},202);
 const {data,error}=await db.rpc('submit_reports',{p_reports:reports});dbError(error);
 return result({accepted:data?.accepted??[],errors:[...errors,...(data?.errors??[])]},202);
});}
