import type {SupabaseClient} from '@supabase/supabase-js';
import {z} from 'zod';

const claims=z.array(z.object({mediaId:z.uuid(),claim:z.uuid(),path:z.string().regex(/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/source$/i)})).max(20);

/** Only explicitly cancelled quarantined objects enter this durable queue.
 * A failed/ambiguous deletion retains its charge; SQL verifies absence before release.
 */
export async function cleanupCancelledMedia(db:SupabaseClient,signal:AbortSignal) {
  if(signal.aborted)return;
  const {data,error}=await db.rpc('claim_cancelled_media_cleanup',{p_limit:10}).abortSignal(signal);
  if(error){if(error.code==='PGRST202')return;throw new Error('Cancelled attachment cleanup unavailable.');}
  for(const item of claims.parse(data??[])) {
    if(signal.aborted)return;
    let deleted=false;
    try {
      const result=await db.storage.from('incident-media-raw').remove([item.path]);
      deleted=!result.error;
    } catch { /* An interrupted request never releases reserved capacity. */ }
    if(signal.aborted)return;
    const result=await db.rpc('finish_cancelled_media_cleanup',{p_media_id:item.mediaId,p_claim:item.claim,p_deleted:deleted}).abortSignal(signal);
    if(result.error)throw new Error('Cancelled attachment cleanup acknowledgement unavailable.');
  }
}
