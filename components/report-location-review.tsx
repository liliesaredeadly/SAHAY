'use client';

import {useEffect,useState} from 'react';
import {ageOf,countdown,mapsUrl,readLocation,visibleMarker,type Marker} from './report-location-data';
import {useAccountAccess} from './account-access';
import './report-location.css';

interface Snapshot {reportId:string;ownerId?:string;demo:boolean;accountSignal?:AbortSignal;marker:Marker|null;status:'loading'|'ready'|'failed'|'paused';checkedAt:number;}
export function ReportLocationReview({reportId,demo,ownerId}:{reportId:string;demo:boolean;ownerId?:string}){
 const access=useAccountAccess(),[open,setOpen]=useState(false),[snapshot,setSnapshot]=useState<Snapshot|null>(null),[now,setNow]=useState(0);
 const current=snapshot?.reportId===reportId&&snapshot.ownerId===ownerId&&snapshot.demo===demo&&snapshot.accountSignal===access?.signal&&!access?.signal.aborted?snapshot:null;
 useEffect(()=>{
  if(!open)return;
  let disposed=false,epoch=0,inFlight:AbortController|null=null,poll:ReturnType<typeof setInterval>|undefined,clock:ReturnType<typeof setInterval>|undefined;
  const allowed=()=>!access?.signal.aborted&&(demo||navigator.onLine!==false&&document.visibilityState!=='hidden');
  const clear=(status:Snapshot['status'])=>{epoch++;inFlight?.abort();inFlight=null;clearInterval(poll);clearInterval(clock);poll=clock=undefined;setSnapshot({reportId,ownerId,demo,accountSignal:access?.signal,marker:null,status,checkedAt:0});setNow(Date.now());};
  async function refresh(){
   if(disposed||inFlight||!allowed())return;
   const controller=new AbortController(),generation=++epoch;inFlight=controller;
   const signal=access?AbortSignal.any([controller.signal,access.signal]):controller.signal;
   try{const data=await readLocation(reportId,demo,signal);if(!disposed&&!signal.aborted&&generation===epoch&&allowed()){const checkedAt=Date.now();setSnapshot({reportId,ownerId,demo,accountSignal:access?.signal,marker:data.marker,status:'ready',checkedAt});setNow(checkedAt);}}
   catch{if(!disposed&&!signal.aborted&&generation===epoch)setSnapshot({reportId,ownerId,demo,accountSignal:access?.signal,marker:null,status:'failed',checkedAt:0});}
   finally{if(inFlight===controller)inFlight=null;}
  }
  const foreground=()=>{clear(allowed()?'loading':'paused');if(!allowed())return;void refresh();poll=setInterval(()=>void refresh(),5000);clock=setInterval(()=>setNow(Date.now()),1000);};
  foreground();window.addEventListener('online',foreground);window.addEventListener('offline',foreground);document.addEventListener('visibilitychange',foreground);access?.signal.addEventListener('abort',foreground,{once:true});
  return()=>{disposed=true;epoch++;inFlight?.abort();clearInterval(poll);clearInterval(clock);window.removeEventListener('online',foreground);window.removeEventListener('offline',foreground);document.removeEventListener('visibilitychange',foreground);access?.signal.removeEventListener('abort',foreground);};
 },[reportId,ownerId,demo,open,access]);
 const point=visibleMarker(current?.marker??null,now),status=access?.signal.aborted?'paused':current?.status??'loading';
 return <div className="report-location location-review"><button type="button" aria-expanded={open} className="location-toggle" onClick={()=>{setSnapshot(null);setOpen(!open);}}>Private reporter location</button>{open&&<div className="location-controls">
  {status==='loading'?<p>Checking the latest shared point…</p>:status==='paused'?<p role="status">Location paused. Reconnect or reopen the signed-in workspace to check again.</p>:status==='failed'||now-(current?.checkedAt??0)>12000?<p role="status">Location unavailable. Retrying…</p>:point?<><strong>{demo?'Synthetic reporter':'Reporter'} · {point.mode==='live'?'Live share':'One-time point'}</strong><div>{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)} · Accuracy ±{Math.ceil(point.accuracy)} m</div><div>Fix {ageOf(point.capturedAt,now)} · Received {ageOf(point.receivedAt,now)}{point.expiresAt&&<> · {countdown(Date.parse(point.expiresAt),now)} remaining</>}</div><a href={mapsUrl(point.latitude,point.longitude)} target="_blank" rel="noopener noreferrer">Open reporter position in Google Maps ↗</a><small>Opening Google Maps shares this point with Google. Verify the incident site separately.</small></>:<p>No reporter location is currently shared.</p>}
 </div>}</div>;
}
