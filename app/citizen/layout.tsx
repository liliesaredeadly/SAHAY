import {requireProfile} from '../../lib/supabase/guards';
import {WorkspaceProvider} from '../../components/workspace-provider';

export const dynamic = 'force-dynamic';
export const metadata = {title: 'Citizen dashboard'};

export default async function Layout({children}: {children: React.ReactNode}) {
  const profile = await requireProfile();
  return <WorkspaceProvider profile={profile} reportsOnly>{children}</WorkspaceProvider>;
}
