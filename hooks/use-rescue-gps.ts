'use client';

import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createClient} from '../lib/supabase/browser';
import {liveDuration} from '../components/report-location-data';
import {rescueErrorMessage,stopRescueLocation,writeRescueFix} from '../components/rescue-tracking-data';
import type {RescueConsent,RescueFix,RescueTrackingState} from '../types/rescue-tracking';

interface Identity {ownerId:string; demo:boolean}
interface Props extends Identity {
  reportId:string;
  state:RescueTrackingState|null;
  onState:(state:RescueTrackingState)=>void;
}
type Phase = 'idle'|'acquiring'|'sharing'|'paused'|'error';
interface View {phase:Phase;message:string;consent:RescueConsent|null;pendingStop:boolean}
const initial:View={phase:'idle',message:'',consent:null,pendingStop:false};
type Identifiers = Pick<RescueConsent,'id'|'base'|'assignmentRevision'>;
type Stop = Identifiers & {reportId:string;ownerId:string};
const prefix='sahay.rescue.stop.';
const changed='sahay-rescue-stop';
const terminalStopCodes=new Set(['FORBIDDEN','VERSION_CONFLICT','INACTIVE_REPORT','SHARE_ENDED']);
const memory=new Map<string,Stop>();
const sendingStops=new Map<string,Promise<void>>();
function keyFor(s:Stop) {return prefix+[s.ownerId,s.reportId,s.id].join('.');}
function forget(stop:Stop) {
  const key=keyFor(stop);
  memory.delete(key);
  try {localStorage.removeItem(key);} catch { /* The server has fenced this session. */ }
  window.dispatchEvent(new CustomEvent(changed,{detail:stop}));
}
function remember(ownerId:string,reportId:string,c:Identifiers) {
  const stop:Stop={ownerId,reportId,id:c.id,base:c.base,assignmentRevision:c.assignmentRevision};
  const key=keyFor(stop);
  memory.set(key,stop);
  try {localStorage.setItem(key,JSON.stringify([stop.base,stop.assignmentRevision]));} catch { /* Retry in memory. */ }
  window.dispatchEvent(new CustomEvent(changed,{detail:stop}));
}
function pending(ownerId:string,reportId?:string) {
  const ownerPrefix=prefix+ownerId+'.';
  try {
    for (let i=0;i<localStorage.length;i++) {
      const key=localStorage.key(i);
      if (!key?.startsWith(ownerPrefix)) continue;
      const [idReport,id]=key.slice(ownerPrefix.length).split('.');
      const counters:unknown=JSON.parse(localStorage.getItem(key)??'null');
      if (idReport && id && Array.isArray(counters) && counters.length===2 &&
        counters.every(value=>Number.isSafeInteger(value) && value>=0))
        memory.set(key,{ownerId,reportId:idReport,id,base:counters[0],assignmentRevision:counters[1]});
    }
  } catch { /* Blocked browser storage still permits in-memory retry. */ }
  return Array.from(memory.values()).filter(s=>s.ownerId===ownerId && (!reportId || s.reportId===reportId));
}
async function flush(ownerId:string) {
  if (!navigator.onLine) return;
  await Promise.all(pending(ownerId).map(async s=>{
    const key=keyFor(s);
    const underway=sendingStops.get(key);
    if (underway) return underway;
    const send=async()=>{
      try {
        const auth=createClient().auth;
        const {data}=await auth.getSession();
        if (data.session?.user.id!==s.ownerId || !navigator.onLine) return;
        try {
          await stopRescueLocation(s.reportId,false,{id:s.id,base:s.base,assignmentRevision:s.assignmentRevision});
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && typeof error.code==='string' && terminalStopCodes.has(error.code))) return;
          // A denied Stop is definitive only for the authenticated original owner.
          const verified=await auth.getUser();
          if (verified.error || verified.data.user?.id!==s.ownerId) return;
        }
        forget(s);
      } catch { /* Retry unacknowledged cancellations for this owner. */ }
    };
    const promise=send().finally(()=>sendingStops.delete(key));
    sendingStops.set(key,promise);
    return promise;
  }));
}
export function RescueLocationRevocations({ownerId,demo}:Identity) {
  useEffect(()=>{
    if (demo) return;
    let matches=false;
    const retry=()=>{if (matches) void flush(ownerId);};
    const {data:{subscription}}=createClient().auth.onAuthStateChange((_event,session)=>{
      matches=session?.user.id===ownerId;
      // Supabase auth callbacks execute under its lock.
      if (matches) queueMicrotask(retry);
    });
    window.addEventListener('online',retry);
    const timer=window.setInterval(retry,15_000);
    return ()=>{matches=false;subscription.unsubscribe();window.removeEventListener('online',retry);window.clearInterval(timer);};
  },[ownerId,demo]);
  return null;
}

interface Session {
  consent:RescueConsent;
  acknowledged:boolean;
  attempted:boolean;
  lastAttempt:number;
  latestTime:number;
  latest?:RescueFix;
  upload?:AbortController;
  watch?:number;
  demoTimer?:number;
  timer?:number;
  epoch:number;
  collecting:boolean;
}
function pause(s:Session) {
  s.epoch++;
  s.collecting=false;
  if (s.watch!==undefined) navigator.geolocation.clearWatch(s.watch);
  window.clearInterval(s.demoTimer);
  window.clearTimeout(s.timer);
  s.upload?.abort();
  s.watch=s.demoTimer=s.timer=s.upload=s.latest=undefined;
}
function controller(identity:Identity & {reportId:string},snapshot:()=>Props,show:(v:View)=>void) {
  const {ownerId,reportId,demo}=identity;
  let session:Session|null=null;
  let handle:RescueConsent|null=null;
  let canceled:Identifiers|null=null;
  let matches=demo;
  let signingOut=false;
  let mounted=true;
  let view:View={...initial};
  const visible=()=>navigator.onLine && !document.hidden;
  function display(change:Partial<View>) {
    view={...view,...change};
    if (mounted) show(view);
  }
  function permitted(state:RescueTrackingState|null) {
    return !!state && matches && state.reportId===reportId && state.active && state.permissions.canPublish &&
      state.assignment?.responderId===ownerId;
  }
  function drop() {
    if (session) pause(session);
    session=null;
    handle=null;
  }
  function scrub(c:Identifiers) {
    const {state,onState}=snapshot();
    if (mounted && matches && visible() && state?.reportId===reportId && state.assignmentRevision===c.assignmentRevision &&
      state.teamPoint?.sessionId===c.id) onState({...state,teamPoint:null});
  }
  function cancel(c:Identifiers) {
    canceled={id:c.id,base:c.base,assignmentRevision:c.assignmentRevision};
    if (demo) {
      void stopRescueLocation(reportId,true,c).catch(()=>{});
    } else {
      remember(ownerId,reportId,c);
      if (matches && navigator.onLine) void flush(ownerId);
    }
  }
  function stop() {
    const c=session?.consent??handle;
    if (!c) return;
    drop();
    display({consent:null,phase:'idle',pendingStop:!demo,
      message:demo?'Synthetic location sharing stopped.':'Stop pending—connect to confirm.'});
    scrub(c);
    cancel(c);
  }
  function end(message:string,phase:Phase='error',tombstone=true) {
    const s=session;
    drop();
    display({phase,message,consent:null});
    if (s && tombstone && s.attempted) cancel(s.consent);
  }
  function current(s:Session,epoch:number) {
    return mounted && session===s && s.epoch===epoch && s.collecting && visible() && permitted(snapshot().state) &&
      snapshot().state?.assignmentRevision===s.consent.assignmentRevision && Date.now()<s.consent.start+liveDuration;
  }
  function schedule(s:Session,epoch:number) {
    if (!current(s,epoch) || !s.latest || s.upload || s.timer!==undefined) return;
    const wait=s.lastAttempt+5000-Date.now();
    if (wait>0) {
      s.timer=window.setTimeout(()=>{s.timer=undefined;schedule(s,epoch);},wait);
      return;
    }
    const fix=s.latest;
    s.latest=undefined;
    if (fix.timestamp<Date.now()-60_000) return;
    const upload=new AbortController();
    s.upload=upload;
    s.attempted=true;
    s.lastAttempt=Date.now();
    void writeRescueFix(reportId,demo,s.consent,fix,s.acknowledged,upload.signal).then(next=>{
      if (!current(s,epoch)) return;
      const context=snapshot();
      if (!permitted(next) || next.assignmentRevision!==s.consent.assignmentRevision ||
        next.sessionVersion!==s.consent.base+1 || next.teamPoint?.sessionId!==s.consent.id) {
        end('Location sharing changed. Review this rescue task.'); return;
      }
      s.acknowledged=true;
      handle=s.consent;
      // Preserve independently polled status and victim-access changes.
      const point=context.state?.teamPoint;
      if (point?.sessionId!==s.consent.id || Date.parse(point.capturedAt)<=Date.parse(next.teamPoint.capturedAt))
        context.onState({...context.state!,teamPoint:next.teamPoint,sessionVersion:next.sessionVersion});
      display({phase:'sharing',message:demo?'Sharing a synthetic demo location.':'Location sharing is active.'});
    }).catch(error=>{
      if (!current(s,epoch)) return;
      if (['SHARE_ENDED','SHARE_CHANGED','FORBIDDEN','INACTIVE_REPORT','VERSION_CONFLICT'].includes(error?.code)) {
        end(rescueErrorMessage(error));return;
      }
      display({message:'Delivery unconfirmed. Waiting for a fresh device location.'});
    }).finally(()=>{
      if (s.upload===upload) {s.upload=undefined;schedule(s,epoch);}
    });
  }
  function collect(s:Session) {
    if (s.collecting) return;
    s.collecting=true;
    const epoch=++s.epoch;
    const resumedAt=Date.now();
    function sample(f:RescueFix) {
      if (!current(s,epoch) || !Number.isFinite(f.timestamp) || f.timestamp<resumedAt || f.timestamp<=s.latestTime ||
        f.timestamp>Date.now()+5000 || !Number.isFinite(f.latitude) || Math.abs(f.latitude)>90 ||
        !Number.isFinite(f.longitude) || Math.abs(f.longitude)>180 || !Number.isFinite(f.accuracy) || f.accuracy<0) return;
      s.latestTime=f.timestamp;
      s.latest=f;
      schedule(s,epoch);
    }
    display({phase:'acquiring',message:demo?'Preparing a synthetic location.':'Waiting for a fresh device location.'});
    if (demo) {
      const synthetic=()=>sample({latitude:22.5920,longitude:88.3682,accuracy:25,timestamp:Date.now()});
      synthetic();
      s.demoTimer=window.setInterval(synthetic,5000);
      return;
    }
    try {
      const watch=navigator.geolocation.watchPosition(position=>{
        const {latitude,longitude,accuracy}=position.coords;
        sample({latitude,longitude,accuracy,timestamp:position.timestamp});
      },error=>{
        if (!current(s,epoch)) return;
        if (error.code===1) end('Location permission is off. Allow access to share this device’s location.');
        else display({message:'Waiting for a fresh device location.'});
      },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
      if (current(s,epoch)) s.watch=watch;
      else navigator.geolocation.clearWatch(watch);
    } catch {end('Location permission is unavailable. Check your browser settings.');}
  }
  function sync() {
    const state=snapshot().state;
    const time=Date.now();
    const s=session;
    if (view.pendingStop && state?.reportId===reportId && matches && !demo) {
      for (const intent of pending(ownerId,reportId)) {
        if (state.assignmentRevision>intent.assignmentRevision || state.sessionVersion>intent.base+1) forget(intent);
      }
    }
    if (s) {
      if (time>=s.consent.start+liveDuration) {end('The 15-minute sharing period ended.','idle');return;}
      if (state && (!permitted(state) || state.assignmentRevision!==s.consent.assignmentRevision ||
        (state.sessionVersion!==s.consent.base && !(state.sessionVersion===s.consent.base+1 && state.teamPoint?.sessionId===s.consent.id)))) {
        end('Location sharing changed. Review this rescue task.','idle');return;
      }
      if (!state || !visible()) {
        if (s.collecting) pause(s);
        if (view.phase!=='paused') display({phase:'paused',message:'GPS paused. Keep this page open and online to share.'});
        return;
      }
      collect(s);
    } else {
      if (state && !permitted(state)) handle=null;
      else if (state?.teamPoint?.sessionId && state.sessionVersion>0 && state.teamPoint.sessionId!==canceled?.id) {
        const point=state.teamPoint;
        handle={id:point.sessionId!,base:state.sessionVersion-1,assignmentRevision:state.assignmentRevision,start:Date.parse(point.startedAt)};
      } else if (state) handle=null;
      if (handle && time>=handle.start+liveDuration) handle=null;
      if (view.consent?.id!==handle?.id) display({consent:handle});
    }
  }
  function start() {
    const state=snapshot().state;
    if (!state || !permitted(state) || !visible() || session || handle || view.pendingStop ||
      (!demo && pending(ownerId,reportId).length)) return;
    if (!demo && !navigator.geolocation) {
      display({phase:'error',message:'This browser cannot provide a device location.'});return;
    }
    const consent={id:crypto.randomUUID(),base:state.sessionVersion,assignmentRevision:state.assignmentRevision,start:Date.now()};
    session={consent,epoch:0,collecting:false,attempted:false,acknowledged:false,lastAttempt:-Infinity,latestTime:-Infinity};
    display({consent});
    collect(session);
  }
  function leave() {
    const s=session;
    drop();
    display({...initial});
    if (s) cancel(s.consent);
  }
  function signout() {
    signingOut=true;
    leave();
    matches=false;
  }
  function refreshStops() {
    if (demo || !matches) return;
    const stops=pending(ownerId,reportId);
    const c=session?.consent??handle;
    if (c && stops.some(stop=>stop.id===c.id)) {
      canceled=c;
      drop();
      scrub(c);
      display({phase:'idle',consent:null});
    }
    const isPending=stops.length>0;
    if (isPending!==view.pendingStop) display({pendingStop:isPending,
      message:isPending?'Stop pending—connect to confirm.':'Location sharing stopped.'});
  }
  function onStorage(event:StorageEvent) {
    if (!event.key?.startsWith(prefix+ownerId+'.'+reportId+'.')) return;
    if (event.newValue===null) memory.delete(event.key);
    refreshStops();
  }
  function reconnect() {sync();if (!demo && matches) void flush(ownerId);}
  const subscription=demo?undefined:createClient().auth.onAuthStateChange((_event,next)=>{
    matches=!signingOut && next?.user.id===ownerId;
    if (!matches) leave();
    else {refreshStops();sync();}
  }).data.subscription;
  window.addEventListener(changed,refreshStops);
  window.addEventListener('storage',onStorage);
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('online',reconnect);
  window.addEventListener('offline',sync);
  window.addEventListener('pagehide',leave);
  window.addEventListener('sahay-before-signout',signout);
  return {start,stop,sync,dispose() {
    mounted=false;
    subscription?.unsubscribe();
    window.removeEventListener(changed,refreshStops);
    window.removeEventListener('storage',onStorage);
    document.removeEventListener('visibilitychange',sync);
    window.removeEventListener('online',reconnect);
    window.removeEventListener('offline',sync);
    window.removeEventListener('pagehide',leave);
    window.removeEventListener('sahay-before-signout',signout);
    leave();
  }};
}
export function useRescueGps(props:Props) {
  const {ownerId,reportId,demo,state}=props;
  const latest=useRef(props);
  const api=useRef<ReturnType<typeof controller>|null>(null);
  const [view,setView]=useState<View>(initial);
  const [now,setNow]=useState(Date.now);
  useLayoutEffect(()=>{latest.current=props;});
  useLayoutEffect(()=>{
    setView(initial);
    const active=controller({ownerId,reportId,demo},()=>latest.current,setView);
    api.current=active;
    active.sync();
    const timer=window.setInterval(()=>{active.sync();setNow(Date.now());},1000);
    return ()=>{api.current=null;window.clearInterval(timer);active.dispose();};
  },[ownerId,reportId,demo]);
  useLayoutEffect(()=>{api.current?.sync();},[state]);
  return {...view,now,start:()=>api.current?.start(),stop:()=>api.current?.stop()};
}
