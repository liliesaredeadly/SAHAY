import {NextResponse} from 'next/server';
import {createClient} from '../../../../lib/supabase/server';
import {authRedirectPath} from '../../../../lib/security/redirect';
export async function GET(request:Request){const url=new URL(request.url),code=url.searchParams.get('code');const path=authRedirectPath(url.searchParams.get('next'));if(code){const db=await createClient();const {error}=await db.auth.exchangeCodeForSession(code);if(!error)return NextResponse.redirect(new URL(path,url.origin));}return NextResponse.redirect(new URL('/login?error=auth_callback',url.origin));}
