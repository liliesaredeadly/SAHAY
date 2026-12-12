import 'server-only';
import {cache} from 'react';
import {redirect} from 'next/navigation';
import {createClient} from './server';
import {isSupabaseConfigured} from './env';
import type {Profile,Role} from '../../types/domain';
export const requireProfile = cache(async function requireProfile(): Promise<Profile> {
  if (!isSupabaseConfigured()) redirect('/setup');
  const db = await createClient();
  const {data: {user}, error} = await db.auth.getUser();
  if(error&&(error.name==='AuthRetryableFetchError'||(error.status??0)>=500))throw Error('The sign-in service is temporarily unavailable. Please retry.');
  if (error || !user) redirect('/login');
  const {data, error: profileError} = await db.from('profiles').select('*').eq('id', user.id).single();
  if(profileError&&profileError.code!=='PGRST116')throw Error('Your profile service is temporarily unavailable. Please retry.');
  if (!data) redirect('/setup?reason=profile');
  return {
    id: data.id, displayName: data.display_name, role: data.role as Role,
    awaitingStaffApproval: data.role === 'citizen' && Boolean(data.control_room_requested_at),
  };
});
