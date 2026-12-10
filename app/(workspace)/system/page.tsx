import {redirect} from 'next/navigation';
import {requireProfile} from '../../../lib/supabase/guards';
import {canReview} from '../../../types/domain';
import {SystemStatus} from '../../../components/system-status';

export const metadata = {title:'System status'};
export default async function Page() {
  const profile = await requireProfile();
  if (!canReview(profile.role)) redirect(profile.role==='citizen'?'/citizen':'/dashboard');
  return <SystemStatus/>;
}
