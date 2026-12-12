'use client';
import {createBrowserClient} from '@supabase/ssr';
import {publicSupabaseEnv} from './env';
import {boundedSupabaseFetch} from './transport';
export function createClient(){const {url,key}=publicSupabaseEnv();if(!url||!key)throw Error('Configure Supabase before signing in.');return createBrowserClient(url,key,{global:{fetch:boundedSupabaseFetch}});}
