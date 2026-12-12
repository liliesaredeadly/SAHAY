import 'server-only';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {isSupabaseConfigured} from '../supabase/env';
import {createClient} from '../supabase/server';
import type {Profile,Role} from '../../types/domain';
import {logEvent} from '../operations/log';
import {requestMetrics} from '../operations/metrics';
export class HttpError extends Error{constructor(readonly status:number,message:string){super(message)}}
export async function authenticated(){
 if(!isSupabaseConfigured())throw new HttpError(503,'Supabase is not configured. Open Setup or use the synthetic demo.');
 const db=await createClient();
 const {data:{user},error}=await db.auth.getUser();
 if(error && (error.name==='AuthRetryableFetchError'||(error.status??0)>=500))throw new HttpError(503,'The sign-in service is temporarily unavailable. Try again when it reconnects.');
 if(error||!user)throw new HttpError(401,'Sign in to continue.');
 const {data:row,error:failure}=await db.from('profiles').select('id,display_name,role').eq('id',user.id).maybeSingle();
 dbError(failure);
 if(!row)throw new HttpError(403,'Your profile is not available. Apply the database migrations.');
 const profile:Profile={id:row.id,displayName:row.display_name,role:row.role as Role};
 return {db,profile,user};
}
export function requireStaff(profile:Profile){if(profile.role==='citizen')throw new HttpError(403,'Your reports are available in the citizen dashboard.');}
export function operator(profile:Profile){if(!['administrator','operator'].includes(profile.role))throw new HttpError(403,'Only control-room operators and administrators can make this change.');}
export function checkOrigin(request:Request){const origin=request.headers.get('origin');const allowed=new Set([new URL(request.url).origin,process.env.APP_ORIGIN].filter(Boolean));if(!origin||!allowed.has(origin))throw new HttpError(403,'This action must originate from SAHAY.');}
export async function jsonBody<T>(request:Request,schema:z.ZodType<T>,maxBytes=256*1024):Promise<T>{
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw new HttpError(415,'Send a JSON request.');
 if(Number(request.headers.get('content-length'))>maxBytes)throw new HttpError(413,'Request is too large.');
 const reader=request.body?.getReader();
 if(!reader)throw new HttpError(400,'Invalid JSON.');
 const chunks:Uint8Array[]=[];
 let bytes=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>maxBytes){void reader.cancel().catch(()=>{});throw new HttpError(413,'Request is too large.');}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 let parsed:unknown;
 try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,bytes)));}
 catch{throw new HttpError(400,'Invalid JSON.');}
 return schema.parse(parsed);
}
export function result(data:unknown,status=200){return NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});}
export function dbError(error:{code?:string;message?:string}|null){if(!error)return;const message=error.message??'';if(/SUBMISSION_KEY_CONFLICT|SOURCE_REPLAY_UNVERIFIABLE/i.test(message))throw new HttpError(409,'This receipt key already belongs to a different or unverifiable source. Your unsent draft is preserved; use a new report for a changed source.');if(/MEDIA_STORAGE_LIMIT|MEDIA_LIMIT/i.test(message))throw new HttpError(429,'Attachment storage is full or awaiting cancellation cleanup. Keep your files. Contact the control room if capacity remains held.');if(/version|conflict|stale|canonical_link/i.test(message))throw new HttpError(409,'This record changed. Refresh it before reviewing.');if(/rate.limit|quota|budget/i.test(message))throw new HttpError(429,'The request limit has been reached. Try again later.');if(/not found/i.test(message))throw new HttpError(404,'Record not found.');if(/permission|authorized|denied|operator|forbidden/i.test(message)||error.code==='42501')throw new HttpError(403,'Your role cannot perform this action.');if(error.code==='P0001'||error.code==='23514'||error.code==='22023')throw new HttpError(400,'The requested change could not be applied. Check location evidence, status and notes.');throw new HttpError(503,'The database is temporarily unavailable. Your previous reports are preserved.');}
export async function route(fn:()=>Promise<Response>){
 const started=performance.now();
 const measured=(response:Response)=>{requestMetrics.record(response.status,performance.now()-started);return response;};
 try{return measured(await fn());}
 catch(error){
  if(error instanceof z.ZodError)return measured(result({error:'Check the submitted fields.',issues:error.issues.map(i=>({path:i.path.join('.'),message:i.message}))},400));
  const status=error instanceof HttpError?error.status:500;
  const message=error instanceof HttpError?error.message:'The request could not complete. Please try again.';
  if(status<500)return measured(result({error:message},status));
  const reference=crypto.randomUUID();
  logEvent('api_failure',{reference,status},'error');
  return measured(result({error:message,reference},status));
 }
}
