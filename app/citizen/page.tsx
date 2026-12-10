import {CitizenDashboard, CitizenShell} from '../../components/citizen-workspace';
import {createClient} from '../../lib/supabase/server';
import {requireProfile} from '../../lib/supabase/guards';
import type {ReportReceipt} from '../../types/domain';

export default async function Page({searchParams}: {searchParams: Promise<{page?: string}>}) {
  const owner = await requireProfile();
  const requested = Number((await searchParams).page ?? 0);
  const page = Number.isSafeInteger(requested) && requested >= 0 && requested <= 2147483647 ? requested : 0;
  const db = await createClient();
  const {data, error} = await db.rpc('my_report_receipts', {p_page: page});
  const receipts: ReportReceipt[] = data ?? [];
  const visible = receipts.slice(0,20);
  const processing = visible.length ? (await db.from('original_reports').select('id,processing_status')
    .eq('created_by',owner.id).in('id',visible.map(row => row.id))).data : [];
  const byId = new Map((processing ?? []).map(row => [row.id,String(row.processing_status)]));
  return <CitizenShell><CitizenDashboard receipts={visible.map(row => ({...row,assessment:byId.get(row.id)}))} page={page}
    hasOlder={receipts.length > 20} failed={Boolean(error)}/></CitizenShell>;
}
