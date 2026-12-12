'use client';

import {useEffect,useState} from 'react';
import {request} from '../hooks/api';
import type {SavedArea} from './citizen-area';

interface Bulletin {id:string;headline:string;description:string;instruction:string;issuer:string;severity:string;effectiveAt:string;expiresAt:string;sourceUrl:string;language:string;}
interface BulletinSet {checkedAt:string;warnings:Bulletin[];}
interface RainBulletinsProps {area:SavedArea;demo:boolean;owner:string;}
const format=(value:string)=>new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST';
function officialLink(value:string) {
  try {const url=new URL(value);return url.protocol==='https:' && /\.(gov|nic)\.in$/.test(url.hostname)?url.href:null;}catch{return null;}
}
export function RainBulletins(props:RainBulletinsProps) {
  const {area,demo,owner}=props;
  const scope=JSON.stringify([owner,area.state,area.district,area.language,demo]);
  return <ScopedRainBulletins key={scope} {...props}/>;
}
function ScopedRainBulletins({area,demo,owner}:RainBulletinsProps) {
  const [data,setData]=useState<BulletinSet|null>(null),[status,setStatus]=useState('Checking official bulletins…');
  const [refresh,setRefresh]=useState(0),[tick,setTick]=useState(()=>Date.now());
  useEffect(()=>{
    const timer=setInterval(()=>setTick(Date.now()),30_000);return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(demo){setStatus('Demo exercise · Synthetic bulletin');return;}
    const controller=new AbortController();
    const query=new URLSearchParams({state:area.state,district:area.district,language:area.language});
    const key='sahay-rain:'+owner+':'+query;
    try{const last=JSON.parse(localStorage.getItem(key)??'null');if(last&&Array.isArray(last.warnings)&&Number.isFinite(Date.parse(last.checkedAt)))setData(last);}catch{}
    let running=false;
    async function load(){
      if(running||controller.signal.aborted)return;
      running=true;
      try{
        if(!navigator.onLine)throw new Error();
        const next=await request<BulletinSet>('/api/weather?'+query,{signal:controller.signal,cache:'no-store'});
        if(controller.signal.aborted)return;
        setData(next);setStatus('');setTick(Date.now());try{localStorage.setItem(key,JSON.stringify(next));}catch{}
      }catch{if(!controller.signal.aborted)setStatus('Current warnings are unavailable. Any saved bulletin is labeled with its last check.');}
      finally{running=false;}
    }
    const visible=()=>{if(document.visibilityState==='visible')void load();};
    void load();const timer=setInterval(visible,180_000);window.addEventListener('online',visible);window.addEventListener('offline',visible);
    return ()=>{controller.abort();clearInterval(timer);window.removeEventListener('online',visible);window.removeEventListener('offline',visible);};
  },[area.state,area.district,area.language,owner,demo,refresh]);
  const current=data?.warnings.filter(w=>Date.parse(w.expiresAt)>tick);
  return <div className="rain-bulletins">
    {status&&<p role="status">{status}</p>}
    {demo?<p>Heavy rain exercise for {area.district}. Practice opening the bulletin and reviewing its area.</p>:<>
      {data&&<small>Last checked {format(data.checkedAt)}</small>}
      {current?.length===0&&!status&&<p>No active heavy-rain bulletin matched this district at the last check.</p>}
      {current?.map(w=><article key={w.id}><strong lang={w.language}>{w.headline}</strong>
        <p>{w.issuer} · {w.severity}</p><p>Valid through {format(w.expiresAt)}</p>
        <details><summary>Read bulletin</summary><p lang={w.language}>{w.description}</p>{w.instruction&&<p lang={w.language}>{w.instruction}</p>}
          {officialLink(w.sourceUrl)&&<a href={officialLink(w.sourceUrl)!} target="_blank" rel="noreferrer">Original bulletin ↗</a>}</details>
      </article>)}
      <button type="button" onClick={()=>setRefresh(n=>n+1)}>Refresh warnings</button>
    </>}
  </div>;
}
