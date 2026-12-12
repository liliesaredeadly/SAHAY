import 'server-only';
import {createServerClient} from '@supabase/ssr';
import {cookies} from 'next/headers';
import {publicSupabaseEnv} from './env';
import {boundedSupabaseFetch} from './transport';
export async function createClient(){const jar=await cookies();const {url,key}=publicSupabaseEnv();if(!url||!key)throw Error('Supabase is not configured.');return createServerClient(url,key,{global:{fetch:boundedSupabaseFetch},cookies:{getAll:()=>jar.getAll(),setAll(values){try{values.forEach(({name,value,options})=>jar.set(name,value,options));}catch{/* Server Components cannot write cookies; proxy refreshes them. */}}}});}
