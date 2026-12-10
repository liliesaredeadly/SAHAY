import {CitizenDashboard, CitizenShell} from '../../components/citizen-workspace';
import {createClient} from '../../lib/supabase/server';
import {requireProfile} from '../../lib/supabase/guards';
import type {ReportReceipt} from '../../types/domain';

export default async function Page({searchParams}: {searchParams: Promise<{page?: string}>}) {
  await requireProfile();
  const requested = Number((await searchParams).page ?? 0);
  const page = Number.isSafeInteger(requested) && requested >= 0 && requested <= 2147483647 ? requested : 0;
  const db = await createClient();
  const {data, error} = await db.rpc('my_report_receipts', {p_page: page});
  const receipts: ReportReceipt[] = data ?? [];
  return <CitizenShell><CitizenDashboard receipts={receipts.slice(0,20)} page={page}
    hasOlder={receipts.length > 20} failed={Boolean(error)}/></CitizenShell>;
}
