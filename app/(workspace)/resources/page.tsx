import {redirect} from 'next/navigation';
import {ResourceInventory} from '../../../components/resource-inventory';
import {requireProfile} from '../../../lib/supabase/guards';
import {canReview} from '../../../types/domain';

export default async function ResourcePage() {
  const profile = await requireProfile();
  if (!canReview(profile.role)) redirect(profile.role==='citizen'?'/citizen':'/dashboard');
  return <ResourceInventory/>;
}
