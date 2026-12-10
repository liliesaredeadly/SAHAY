import 'server-only';
import {cache} from 'react';
import {redirect} from 'next/navigation';
import {createClient} from './server';
import {isSupabaseConfigured} from './env';
import type {Profile,Role} from '../../types/domain';
export const requireProfile = cache(async function requireProfile(): Promise<Profile> {if(!isSupabaseConfigured())redirect('/setup');const db=await createClient();const {data:{user},error}=await db.auth.getUser();if(error||!user)redirect('/login');const {data,error:profileError}=await db.from('profiles').select('id,display_name,role').eq('id',user.id).single();if(profileError||!data)redirect('/setup?reason=profile');return {id:data.id,displayName:data.display_name,role:data.role as Role};
});
