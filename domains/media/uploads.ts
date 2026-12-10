'use client';
import {Upload} from 'tus-js-client';
import {createClient} from '../../lib/supabase/browser';
import {publicSupabaseEnv} from '../../lib/supabase/env';
import {request} from '../../hooks/api';
import {mediaInput} from './requests';

export async function uploadAttachment(
  file: File, reportId: string, onProgress?: (percent:number) => void,
  signal?: AbortSignal, replay?: {owner: string; key: string},
) {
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
      const {url, key} = publicSupabaseEnv();
      await new Promise<void>((resolve,reject) => {
        const done = (error?:Error) => {
          signal?.removeEventListener('abort',abort);
          if (error) reject(error); else resolve();
        };
        const upload = new Upload(file, {
          endpoint:url+'/storage/v1/upload/resumable', retryDelays:[0,1000,3000,5000],
          chunkSize:6*1024*1024, uploadDataDuringCreation:true, removeFingerprintOnSuccess:true,
          fingerprint:async () => url+'/incident-media-raw/'+asset.storage_path,
          headers:{authorization:'Bearer '+session.access_token, apikey:key, 'x-upsert':'false'},
          metadata:{bucketName:'incident-media-raw', objectName:asset.storage_path, contentType:mime, cacheControl:'0'},
          onProgress:(sent,total) => onProgress?.(Math.round(sent/total*100)),
          onError:() => done(new Error('The attachment upload was interrupted. Try again when connected.')),
          onSuccess:() => done(),
        });
        const abort = () => {void upload.abort().then(() => done(new DOMException('Upload cancelled.','AbortError')),done);};
        if (signal?.aborted) {abort(); return;}
        signal?.addEventListener('abort',abort,{once:true});
        void upload.findPreviousUploads().then(previous => {
          if (signal?.aborted) return;
          if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
          upload.start();
        }).catch(done);
      });
    }
    await request('/api/media/'+asset.id+'/finalize', {method:'POST', headers, body:'{}', signal});
  } catch (error) {
    // Durable submissions keep their registered asset and resume, including after an ambiguous acknowledgment.
    if (!replay) await fetch('/api/media/'+asset.id,{method:'DELETE'}).catch(()=>{});
    throw error;
  }
}
