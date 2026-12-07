import {requireProfile} from '../../lib/supabase/guards';
import {WorkspaceProvider} from '../../components/workspace-provider';
import {WorkspaceShell} from '../../components/workspace-shell';
export const dynamic='force-dynamic';
export default async function Layout({children}:{children:React.ReactNode}){const profile=await requireProfile();return <WorkspaceProvider profile={profile}><WorkspaceShell>{children}</WorkspaceShell></WorkspaceProvider>;}
