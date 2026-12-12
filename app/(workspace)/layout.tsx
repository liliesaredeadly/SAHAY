import {redirect} from 'next/navigation';
import {requireProfile} from '../../lib/supabase/guards';
import {AccountWorkspaceProvider} from '../../components/workspace-provider';
import {WorkspaceShell} from '../../components/workspace-shell';
export const dynamic='force-dynamic';
export default async function Layout({children}:{children:React.ReactNode}){const profile=await requireProfile();if(profile.role==='citizen')redirect('/citizen');return <AccountWorkspaceProvider key={profile.id+':'+profile.role} profile={profile}><WorkspaceShell>{children}</WorkspaceShell></AccountWorkspaceProvider>;}
