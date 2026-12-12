'use client';
import {Upload} from 'tus-js-client';
import {createClient} from '../../lib/supabase/browser';
import {publicSupabaseEnv} from '../../lib/supabase/env';
import {request,ApiError} from '../../hooks/api';
import {mediaInput} from './requests';

export async function uploadAttachment(
  file: File, reportId: string, onProgress?: (percent:number) => void,
  signal?: AbortSignal, replay?: {owner: string; key: string},
) {
  const deadline=new AbortController(),timer=setTimeout(()=>deadline.abort(new ApiError('The attachment upload timed out. Your saved attachment can be retried when connected.',408,'UPLOAD_TIMEOUT')),180000);
  const active=signal?AbortSignal.any([signal,deadline.signal]):deadline.signal;
  let stop:()=>void=()=>{};
  const cancelled=new Promise<never>((_resolve,reject)=>{stop=()=>reject(active.reason);if(active.aborted)stop();else active.addEventListener('abort',stop,{once:true});});
  try{return await Promise.race([transferAttachment(file,reportId,onProgress,active,replay),cancelled]);}
  finally{clearTimeout(timer);active.removeEventListener('abort',stop);}
}
async function transferAttachment(file:File,reportId:string,onProgress:((percent:number)=>void)|undefined,signal:AbortSignal,replay?:{owner:string;key:string}){
  signal.throwIfAborted();
  const mime = file.type.split(';')[0].toLowerCase();
  const kind = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : 'audio';
  const input = mediaInput.parse({reportId, kind, filename:file.name, mime, bytes:file.size, submissionKey:replay?.key});
  const headers = replay ? {'X-Submission-Owner':replay.owner} : undefined;
  const asset = await request<{id:string; storage_path:string; uploaded?:boolean; object_present?:boolean; status?:string}>(
    '/api/media', {method:'POST', headers, body:JSON.stringify(input), signal},
  );
  if (asset.uploaded) return;
  if (asset.status === 'rejected') throw new Error('The server rejected this attachment.');
  try {
    if (!asset.object_present) {
      const {data:{session}, error} = await createClient().auth.getSession();
      if (error || !session || (replay && session.user.id !== replay.owner)) {
        throw new Error('Sign in with the account that saved this attachment.');
      }
      signal.throwIfAborted();
      const {url, key} = publicSupabaseEnv();
      await new Promise<void>((resolve,reject) => {
        let settled=false;
        const done = (error?:unknown) => {
          if(settled)return;settled=true;
          signal.removeEventListener('abort',abort);
          if (error!==undefined) reject(error); else resolve();
        };
        const upload = new Upload(file, {
          endpoint:url+'/storage/v1/upload/resumable', retryDelays:[0,1000,3000,5000],
          chunkSize:6*1024*1024, uploadDataDuringCreation:true, removeFingerprintOnSuccess:true,
          fingerprint:async () => url+'/incident-media-raw/'+asset.storage_path,
          headers:{authorization:'Bearer '+session.access_token, apikey:key, 'x-upsert':'false'},
          metadata:{bucketName:'incident-media-raw', objectName:asset.storage_path, contentType:mime, cacheControl:'0'},
          onProgress:(sent,total) => {if(!settled&&!signal.aborted)onProgress?.(Math.round(sent/total*100));},
          onError:() => done(new Error('The attachment upload was interrupted. Try again when connected.')),
          onSuccess:() => done(),
        });
        const abort = () => {if(settled)return;try{void upload.abort(false).catch(()=>{});}catch{/* The caller still receives cancellation if the transport cannot acknowledge it. */}done(signal.reason??new DOMException('Upload cancelled.','AbortError'));};
        if (signal?.aborted) {abort(); return;}
        signal?.addEventListener('abort',abort,{once:true});
        void upload.findPreviousUploads().then(previous => {
          if (settled||signal.aborted) return;
          if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
          upload.start();
        }).catch(done);
      });
    }
    await request('/api/media/'+asset.id+'/finalize', {method:'POST', headers, body:'{}', signal});
  } catch (error) {
    // Durable submissions keep their registered asset and resume, including after an ambiguous acknowledgment.
    if (!replay&&!(signal.aborted&&signal.reason instanceof ApiError&&signal.reason.code==='UPLOAD_TIMEOUT'))await fetch('/api/media/'+asset.id,{method:'DELETE',signal:AbortSignal.timeout(20000)}).catch(()=>{});
    throw error;
  }
}
