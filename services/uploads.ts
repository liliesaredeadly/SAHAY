'use client';
import {Upload} from 'tus-js-client';
import {createClient} from '../lib/supabase/browser';
import {publicSupabaseEnv} from '../lib/supabase/env';
import {mediaInput} from '../lib/validation/requests';
async function api(url:string,body:unknown,signal?:AbortSignal){const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});const data=await response.json();if(!response.ok)throw Error(data.error??'The upload request failed.');return data;}
export async function uploadAttachment(file:File,reportId:string,onProgress?:(percent:number)=>void,signal?:AbortSignal):Promise<void>{
 const db=createClient();const kind=file.type.startsWith('image/')?'image':file.type.startsWith('video/')?'video':'audio';
 // MediaRecorder MIME parameters are not part of the storage content type.
 const mime=file.type.split(';')[0].toLowerCase();
 const input=mediaInput.parse({reportId,kind,filename:file.name,mime,bytes:file.size});
 const asset=await api('/api/media',input,signal);
 try{
  const {data:{session},error}=await db.auth.getSession();if(error||!session)throw Error('Sign in again before uploading.');
  await new Promise<void>((resolve,reject)=>{
   const upload=new Upload(file,{endpoint:publicSupabaseEnv().url+'/storage/v1/upload/resumable',retryDelays:[0,1000,3000,5000],chunkSize:6*1024*1024,uploadDataDuringCreation:true,removeFingerprintOnSuccess:true,headers:{authorization:'Bearer '+session.access_token,apikey:publicSupabaseEnv().key,'x-upsert':'false'},metadata:{bucketName:'incident-media-raw',objectName:asset.storage_path,contentType:mime,cacheControl:'0'},onProgress:(sent,total)=>onProgress?.(Math.round(sent/total*100)),onError:()=>{signal?.removeEventListener('abort',abort);reject(Error('Upload interrupted. Your text report is preserved; try the attachment again.'));},onSuccess:()=>{signal?.removeEventListener('abort',abort);resolve();}});
   const abort=()=>{void upload.abort().finally(()=>reject(new DOMException('Upload cancelled.','AbortError')));};
   if(signal?.aborted){abort();return;}signal?.addEventListener('abort',abort,{once:true});upload.start();
  });
  await api('/api/media/'+asset.id+'/finalize',{},signal);
 }catch(error){await fetch('/api/media/'+asset.id,{method:'DELETE'}).catch(()=>{});throw error;}
}
