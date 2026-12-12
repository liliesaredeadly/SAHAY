import {requireProfile} from '../../lib/supabase/guards';
import {AccountWorkspaceProvider} from '../../components/workspace-provider';
import {CitizenShell} from '../../components/citizen-workspace';
import {RescueTasks} from '../../components/rescue-tracking';

export const dynamic = 'force-dynamic';
export const metadata = {title:'My rescue tasks'};

export default async function Page() {
  const profile = await requireProfile();
  return <AccountWorkspaceProvider key={profile.id+':'+profile.role} profile={profile} reportsOnly>
    <CitizenShell><RescueTasks ownerId={profile.id} demo={false}/></CitizenShell>
  </AccountWorkspaceProvider>;
}
