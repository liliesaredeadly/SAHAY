'use client';
import {useEffect,useRef} from 'react';
import {createClient} from '../lib/supabase/browser';
import {isSupabaseConfigured} from '../lib/supabase/env';
export function useRealtime(onChange:()=>void,enabled=true){
 const callback=useRef(onChange);callback.current=onChange;
 useEffect(()=>{if(!enabled||!isSupabaseConfigured())return;const client=createClient();let timer:ReturnType<typeof setTimeout>|null=null;
  const changed=()=>{if(timer)clearTimeout(timer);timer=setTimeout(()=>callback.current(),250);};
  const channel=client.channel('sahay-private-workspace').on('postgres_changes',{event:'*',schema:'public',table:'incidents'},changed).on('postgres_changes',{event:'*',schema:'public',table:'humanitarian_needs'},changed).on('postgres_changes',{event:'*',schema:'public',table:'original_reports'},changed).subscribe();
  return()=>{if(timer)clearTimeout(timer);void client.removeChannel(channel);};
 },[enabled]);
}
