'use client';
import {useEffect,useRef,useState} from 'react';
import {createClient} from '../lib/supabase/browser';
import {isSupabaseConfigured} from '../lib/supabase/env';
export type RealtimeState='disabled'|'connecting'|'connected'|'reconnecting';
export function useRealtime(onChange:(ids?:string[])=>void,enabled=true){
 const callback=useRef(onChange);callback.current=onChange;
 const [state,setState]=useState<RealtimeState>('disabled');
 useEffect(()=>{if(!enabled||!isSupabaseConfigured()){setState('disabled');return;}const client=createClient();let timer:ReturnType<typeof setTimeout>|null=null,closed=false;const ids=new Set<string>();let unknown=false;setState('connecting');
  const changed=(payload:{table?:string;new?:Record<string,unknown>;old?:Record<string,unknown>})=>{const row=payload.new&&Object.keys(payload.new).length?payload.new:payload.old;const id=payload.table==='incidents'?row?.id:row?.incident_id;if(typeof id==='string')ids.add(id);else unknown=true;if(timer)clearTimeout(timer);timer=setTimeout(()=>{callback.current(unknown?undefined:[...ids]);ids.clear();unknown=false;},250);};
  const channel=client.channel('sahay-private-workspace').on('postgres_changes',{event:'*',schema:'public',table:'incidents'},changed).on('postgres_changes',{event:'*',schema:'public',table:'humanitarian_needs'},changed).on('postgres_changes',{event:'*',schema:'public',table:'original_reports'},changed).subscribe(status=>{if(closed)return;if(status==='SUBSCRIBED'){setState('connected');callback.current();}else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED')setState('reconnecting');});
  return()=>{closed=true;if(timer)clearTimeout(timer);void client.removeChannel(channel);};
 },[enabled]);
 return state;
}
