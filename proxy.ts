import {NextResponse,type NextRequest} from 'next/server';
import {createServerClient} from '@supabase/ssr';
import {isSupabaseConfigured,publicSupabaseEnv} from './lib/supabase/env';
import {boundedSupabaseFetch} from './lib/supabase/transport';
export async function proxy(request:NextRequest){let response=NextResponse.next({request});if(!isSupabaseConfigured())return response;const {url,key}=publicSupabaseEnv();const db=createServerClient(url,key,{global:{fetch:boundedSupabaseFetch},cookies:{getAll:()=>request.cookies.getAll(),setAll(values){values.forEach(({name,value})=>request.cookies.set(name,value));response=NextResponse.next({request});values.forEach(({name,value,options})=>response.cookies.set(name,value,options));}}});await db.auth.getUser();response.headers.set('Cache-Control','private, no-store');return response;}
export const config={matcher:['/((?!_next/static|_next/image|favicon.ico|demo|setup|api/health).*)']};
