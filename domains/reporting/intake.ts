import 'server-only';
import {randomUUID} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {z} from 'zod';
import {dbError, HttpError} from '../../lib/security/http';
import {maskPii} from '../../lib/security/pii';
import {bulkItemKey} from './idempotency';
import {bulkReportInput, reportInput} from './requests';

export async function submitReport(db: SupabaseClient, input: z.infer<typeof reportInput>) {
  const {data, error} = await db.rpc('submit_localized_report', {
    p_text: maskPii(input.text),
    p_location: input.reportedLocation ? maskPii(input.reportedLocation) : null,
    p_channel: input.channel,
    p_idempotency_key: input.idempotencyKey ?? randomUUID(),
    p_region: input.region ?? null,
    p_regional_language: input.regionalLanguage ?? null,
  });
  dbError(error);
  return data;
}

export async function submitBulkReports(db: SupabaseClient, batch: string, input: z.infer<typeof bulkReportInput>) {
  const errors: Array<{index: number; error: string}> = [];
  const reports = input.messages.flatMap((message, index) => {
    const checked = reportInput.safeParse({text: message, channel: 'bulk'});
    if (!checked.success || !checked.data.text.trim()) {
      errors.push({index, error: 'Use a nonempty message of at most 12,000 characters.'});
      return [];
    }
    const text = maskPii(checked.data.text);
    return [{
      index, text,
      idempotency_key: bulkItemKey(batch, index, text),
      region: input.region,
      regional_language: input.regionalLanguage,
    }];
  });
  if (!reports.length) return {accepted: [], errors};

  const {data, error} = await db.rpc('submit_reports', {p_reports: reports});
  dbError(error);
  return {accepted: data?.accepted ?? [], errors: [...errors, ...(data?.errors ?? [])]};
}

export async function retryReport(db: SupabaseClient, id: string) {
  const {data, error} = await db.rpc('retry_report', {p_report_id: id});
  dbError(error);
  return data;
}

export async function readTranslations(db: SupabaseClient, id: string) {
  const {data, error} = await db.from('original_reports').select('translations').eq('id', id).maybeSingle();
  dbError(error);
  if (!data) throw new HttpError(404, 'Report not found.');
  return data.translations;
}
