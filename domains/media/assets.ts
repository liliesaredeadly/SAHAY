import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {z} from 'zod';
import {dbError, HttpError} from '../../lib/security/http';
import {maskPii} from '../../lib/security/pii';
import type {mediaInput} from './requests';

export async function registerMedia(db: SupabaseClient, input: z.infer<typeof mediaInput>) {
  const {data, error} = await db.rpc(input.submissionKey ? 'register_offline_media' : 'register_media', {
    ...(input.submissionKey ? {p_submission_key:input.submissionKey} : {}),
    p_report_id: input.reportId,
    p_kind: input.kind,
    p_filename: maskPii(input.filename.replace(/[\\/\x00-\x1f]/g, '_')),
    p_mime: input.mime,
    p_bytes: input.bytes,
  });
  dbError(error);
  return data;
}

export async function finalizeMedia(db: SupabaseClient, id: string) {
  const {data, error} = await db.rpc('finalize_media', {p_media_id: id});
  dbError(error);
  return data;
}

export async function cancelMedia(db: SupabaseClient, id: string) {
  const {data, error} = await db.rpc('cancel_media', {p_media_id: id});
  dbError(error);
  return data;
}

export async function getPlayback(db: SupabaseClient, id: string) {
  const {data: media, error} = await db.from('media_assets').select('status,processed_path').eq('id', id).maybeSingle();
  dbError(error);
  if (!media) throw new HttpError(404, 'Media not found.');
  if (media.status !== 'ready' || !media.processed_path) {
    throw new HttpError(409, 'This attachment is still being validated or was rejected.');
  }
  const expiresIn = 120;
  const {data, error: signError} = await db.storage.from('incident-media-processed').createSignedUrl(media.processed_path, expiresIn);
  dbError(signError);
  return {url: data?.signedUrl, expiresIn};
}
