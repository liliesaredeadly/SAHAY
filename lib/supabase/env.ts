export function publicSupabaseEnv(){return {url:process.env.NEXT_PUBLIC_SUPABASE_URL??'',key:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY??''};}
export function isSupabaseConfigured(){const {url,key}=publicSupabaseEnv();return /^https?:\/\//.test(url)&&key.length>20;}
