import {requireProfile} from '../../lib/supabase/guards';
import {WorkspaceProvider} from '../../components/workspace-provider';
import {CitizenOutbox} from '../../components/citizen-outbox';
import {issuePass} from '../../domains/delivery/server';

export const dynamic = 'force-dynamic';
export const metadata = {title: 'Citizen dashboard'};

export default async function Layout({children}: {children: React.ReactNode}) {
  const profile = await requireProfile();
  return <CitizenOutbox key={profile.id} owner={profile.id} pass={issuePass(profile.id)}>
    <WorkspaceProvider key={profile.id} profile={profile} reportsOnly>{children}</WorkspaceProvider>
  </CitizenOutbox>;
}
