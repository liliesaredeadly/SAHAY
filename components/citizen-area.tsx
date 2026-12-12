'use client';

import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {ChevronDown,CloudRain,MapPin} from 'lucide-react';
import {createClient} from '../lib/supabase/browser';
import {regions,languageNames} from '../domains/reporting/regions';
import {districtsForState,resolveWeatherArea} from '../domains/weather/areas';
import {request,ApiError,errorMessage} from '../hooks/api';
import {useAccountAccess} from './account-access';
import {WeatherChannels,type ChannelConfig} from './weather-channels';
import {RainBulletins} from './rain-bulletins';
import {bindNotificationArea} from '../domains/notifications/device';
import {Modal} from './modal';
import {LocationSearch,PinDetails,placeSubtitle,type LocationChoice,type SelectionPin} from './location-search';
import type LocationMap from './incident-pin-map';
import './citizen-area.css';

export interface SavedArea {
  state:string;district:string;language:string;latitude:number|null;longitude:number|null;
  locality?:string;postcode?:string;landmark?:string;pin?:SelectionPin;
}
function areaLabel(area:SavedArea) {
  return area.landmark||[area.locality||area.district,area.postcode].filter(Boolean).join(' · ');
}
const defaultArea:SavedArea={state:'',district:'',language:'en',latitude:null,longitude:null};
const stateNames=Object.values(regions).map(value=>value.name).sort();

interface AreaContextValue {
  area:SavedArea|null;preview:SavedArea|null;config:ChannelConfig|null;demo:boolean;owner:string;
  open:()=>void;closePreview:()=>void;
}
const AreaContext=createContext<AreaContextValue|null>(null);
export function useSavedArea(){return useContext(AreaContext)?.area??null;}

export function CitizenAreaProvider({owner,demo,children}:{owner:string;demo:boolean;children:ReactNode}) {
  const access=useAccountAccess();
  const [area,setArea]=useState<SavedArea|null>(null);
  const [draft,setDraft]=useState(defaultArea);
  const areaChanged=useRef(false);
  const [editing,setEditing]=useState(false);
  const [choice,setChoice]=useState<LocationChoice|null>(null);
  const [lookupPoint,setLookupPoint]=useState<[number,number]|null>(null);
  const [rememberPin,setRememberPin]=useState(false);
  const [Picker,setPicker]=useState<typeof LocationMap|null>(null);
  const [loadingMap,setLoadingMap]=useState(false);
  const mapRequest=useRef(0);
  const [preview,setPreview]=useState<SavedArea|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [config,setConfig]=useState<ChannelConfig|null>(null);
  const storeKey=(demo?'sahay-demo-area:':'sahay-area:')+owner;

  useEffect(()=>{
    let active=true;
    function apply(value:SavedArea|null) {if(active)setArea(value);}
    let cached:SavedArea|null=null;
    try {
      const saved=JSON.parse(localStorage.getItem(storeKey)??'null') as SavedArea|null;
      if(saved && resolveWeatherArea(saved.district,saved.state)) {cached=saved;apply(saved);}
    } catch {}
    if(!demo) {
      void (async()=>{
        try {
          const {data,error,status}=await createClient().from('weather_areas').select('state,district,language,latitude,longitude').eq('owner_id',owner).maybeSingle();
          if(error && status===401 && active && !access?.signal.aborted)access?.reject();
          if(!error && active && !areaChanged.current) {
            const same=cached&&data&&cached.state===data.state&&cached.district===data.district
              &&cached.latitude===data.latitude&&cached.longitude===data.longitude;
            const value=same?{...cached,...data}:data;
            apply(value);
            try{if(value)localStorage.setItem(storeKey,JSON.stringify(value));else localStorage.removeItem(storeKey);}catch{}
          }
        }catch{}
      })();
    }
    return ()=>{active=false;};
  },[demo,owner,storeKey,access]);
  useEffect(()=>{
    if(demo||(!editing&&!area)||config)return;
    const controller=new AbortController();
    void request<ChannelConfig>('/api/weather/settings',{signal:controller.signal}).then(value=>{if(!controller.signal.aborted)setConfig(value);}).catch(cause=>{
      if(access && !access.signal.aborted && !controller.signal.aborted && cause instanceof ApiError && cause.status===401)access.reject();
    });
    return ()=>controller.abort();
  },[demo,editing,area,config,access]);
  useEffect(()=>{if(!demo)void bindNotificationArea(owner,area).catch(()=>{});},[demo,owner,area]);
  useEffect(()=>{
    if(!editing||!lookupPoint)return;
    const controller=new AbortController();
    const [lat,lon]=lookupPoint;
    const timer=setTimeout(()=>{controller.abort();setLookupPoint(null);},9000);
    void request<{state:string;district:string;name?:string;postcode?:string;approximate?:boolean}>(demo?'/api/locations':'/api/weather/area',{
      method:'POST',signal:controller.signal,body:JSON.stringify({latitude:Number(lat.toFixed(2)),longitude:Number(lon.toFixed(2))})
    }).then(place=>{
      if(controller.signal.aborted)return;
      setDraft(previous=>({...previous,state:place.state,district:place.district,
        locality:place.approximate&&place.name?'Near '+place.name:undefined,postcode:place.postcode}));
    }).catch(cause=>{
      if(access && !access.signal.aborted && !controller.signal.aborted && cause instanceof ApiError && cause.status===401)access.reject();
    }).finally(()=>{if(!controller.signal.aborted)setLookupPoint(null);});
    return ()=>{controller.abort();clearTimeout(timer);};
  },[editing,lookupPoint,demo,access]);

  function open() {
    setChoice(null);setLookupPoint(null);setRememberPin(false);setDraft({...defaultArea,language:area?.language??'en'});setError('');setEditing(true);
  }
  function close() {
    mapRequest.current++;setPicker(null);setLoadingMap(false);setLookupPoint(null);setEditing(false);
  }
  async function openMap() {
    if(!navigator.onLine){setError('The map needs a connection. You can still detect your position.');return;}
    const id=++mapRequest.current;
    setLoadingMap(true);setError('');
    try{const module=await import('./incident-pin-map');if(id===mapRequest.current)setPicker(()=>module.default);}
    catch{if(id===mapRequest.current)setError('The map could not load. Try again or detect your position.');}
    finally{if(id===mapRequest.current)setLoadingMap(false);}
  }
  function choose(place:LocationChoice,adjustingPin=false) {
    setChoice(place);setError('');
    if(!adjustingPin)setRememberPin(false);
    const coords=place.pin?.point;
    setLookupPoint(coords??null);
    setDraft(previous=>({...defaultArea,language:previous.language,state:place.state,district:place.district,
      locality:coords?undefined:place.name,postcode:place.postcode,landmark:adjustingPin?previous.landmark:undefined,
      latitude:coords?Number(coords[0].toFixed(2)):null,longitude:coords?Number(coords[1].toFixed(2)):null}));
  }
  function confirmPin(pin:SelectionPin) {
    if(pin!==choice?.pin) {
      choose({name:pin.source==='device'?'Current device location':'Selected map pin',state:'',district:'',pin},true);
    }
    return '';
  }
  async function save(value:SavedArea|null) {
    setError('');setBusy(true);
    try {
      if(value && !resolveWeatherArea(value.district,value.state))throw new Error('Choose a district from the list.');
      if(!demo){
        const rpc=value?await createClient().rpc('save_weather_area',{p_state:value.state,p_district:value.district,
          p_language:value.language,p_latitude:value.latitude,p_longitude:value.longitude}):await createClient().rpc('forget_weather_area');
        if(rpc.error && rpc.status===401 && !access?.signal.aborted)access?.reject();
        if(rpc.error)throw new Error('Your area could not be saved. Check your connection and workspace setup.');
      }
      access?.signal.throwIfAborted();
      areaChanged.current=true;
      try{if(value)localStorage.setItem(storeKey,JSON.stringify(value));else localStorage.removeItem(storeKey);}catch{}
      setArea(value);setDraft(value??defaultArea);close();setPreview(null);
    } catch(cause){setError(errorMessage(cause));}finally{setBusy(false);}
  }

  return <AreaContext.Provider value={{area,preview,config,demo,owner,open,closePreview:()=>setPreview(null)}}>
    {children}
    {editing&&<Modal title="Choose your area" locationPicker onClose={()=>{if(!busy)close();}}>
    <div className="loc-body" aria-busy={busy} inert={busy}>
      <p className="loc-intro">Find your position and choose where to receive rain warnings.</p>
      {!choice&&<LocationSearch forArea demo={demo} onPick={choose}/>}
      {!choice&&area&&<button type="button" className="loc-saved" onClick={()=>{
        setChoice({name:area.pin?'Saved pin':area.locality||area.district,state:area.state,district:area.district,postcode:area.postcode,
          pin:area.pin});setDraft(area);setRememberPin(Boolean(area.pin));
      }}><MapPin aria-hidden="true"/><span><small>Saved area</small><strong>{areaLabel(area)}, {area.state}</strong></span></button>}
      {choice&&<div className="loc-selection"><MapPin aria-hidden="true"/><span><strong>{choice.name}</strong><small>{placeSubtitle(choice)}</small></span>
        <button type="button" disabled={busy} onClick={()=>{setChoice(null);setLookupPoint(null);setRememberPin(false);setDraft({...defaultArea,language:draft.language});}}>Change</button></div>}
      {choice?.pin&&<><PinDetails pin={choice.pin}/>
        <label className="loc-remember"><input type="checkbox" checked={rememberPin} onChange={e=>setRememberPin(e.target.checked)}/>Remember this pin on this device</label></>}
      <button type="button" className="loc-map-link" disabled={loadingMap} onClick={openMap}><MapPin aria-hidden="true"/>{loadingMap?'Opening map…':choice?.pin?'Adjust pin on map':'Select on map'}</button>
      {lookupPoint&&<p role="status" className="loc-meta">Finding the warning district…</p>}
      {choice?.pin&&!lookupPoint&&<p className="loc-meta">{draft.district?[draft.locality,draft.district,draft.state].filter(Boolean).join(' · '):'Choose the warning district for this pin below.'}</p>}
      {(!choice||choice.pin&&!lookupPoint)&&<details className="loc-browse" key={choice?.pin?(draft.district?'matched':'unmatched'):'browse'} open={choice?.pin&&!draft.district?true:undefined}><summary>{choice?.pin?'Choose warning district':'Browse all districts'}</summary>
      <label>State or union territory<select required value={draft.state} onChange={e=>setDraft({...draft,state:e.target.value,district:'',locality:undefined,postcode:undefined})}>
        <option value="">Choose state</option>{stateNames.map(state=><option key={state}>{state}</option>)}</select></label>
      <label>District<select required disabled={!draft.state} value={draft.district} onChange={e=>setDraft({...draft,district:e.target.value,locality:undefined,postcode:undefined})}>
        <option value="">Choose district</option>{districtsForState(draft.state).map(district=><option key={district}>{district}</option>)}</select></label>
      </details>}
      {(choice||draft.district)&&<label>Street or landmark (optional)<input className="loc-landmark" maxLength={100} value={draft.landmark??''}
        placeholder="e.g. Community hall, Gate 2" onChange={e=>setDraft({...draft,landmark:e.target.value})}/></label>}
      {draft.district&&<><label>Bulletin language<select value={draft.language} disabled={busy} onChange={e=>setDraft({...draft,language:e.target.value})}>
        {Object.entries(languageNames).map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></label>
      <button type="button" className="loc-primary" disabled={busy} onClick={()=>void save({...draft,landmark:draft.landmark?.trim(),
        pin:rememberPin?choice?.pin:undefined})}>{busy?'Saving…':'Save area'}</button>
      {!demo&&<button type="button" className="loc-text-action" disabled={busy} onClick={()=>{setPreview({...draft});setError('');}}>Check warnings once</button>}</>}
      {preview&&!demo&&<div><strong>Rain warnings · {preview.district}</strong><RainBulletins key={[preview.state,preview.district,preview.language].join('/')} area={preview} demo={false} owner={owner}/></div>}
      {area&&<button type="button" className="loc-text-action" disabled={busy} onClick={()=>void save(null)}>Remove area and alerts</button>}
      {error&&<p className="loc-error" role="alert">{error}</p>}
    </div></Modal>}
    {editing&&Picker&&<Picker forArea existing={choice?.pin} initialCenter={choice?.center}
      demo={demo} onClose={()=>setPicker(null)} onConfirm={confirmPin}/>}
  </AreaContext.Provider>;
}

export function CitizenAreaTrigger() {
  const ctx=useContext(AreaContext);
  if(!ctx)return null;
  return <button type="button" className="loc-header-trigger" aria-haspopup="dialog" onClick={ctx.open}>
    <MapPin aria-hidden="true"/><span><small>Your area</small><strong>{ctx.area?areaLabel(ctx.area):'Select location'} <ChevronDown aria-hidden="true"/></strong></span>
  </button>;
}

export function CitizenWeather() {
  const ctx=useContext(AreaContext);
  if(!ctx)return null;
  const {area,preview,owner,demo,config}=ctx;
  return <section className="citizen-area" aria-label="Your area and rain alerts">
    <header><MapPin aria-hidden="true"/><div><h2>{area?area.district+', '+area.state:'Local rain warnings'}</h2>
      <p>{area?'Area for rain warnings':'Choose a district for local rain warnings.'}</p></div>
      <button type="button" onClick={ctx.open}>{area?'Change area':'Choose area'}</button></header>
    {(preview||area)&&<div className="rain-panel"><h3><CloudRain aria-hidden="true"/>{preview?'Rain warnings · '+preview.district:'Rain warnings'}</h3>
      <RainBulletins key={[owner,(preview??area)!.state,(preview??area)!.district,(preview??area)!.language].join('/')} area={(preview??area)!} demo={demo} owner={owner}/>
      {preview&&<button type="button" onClick={ctx.closePreview}>Close one-time check</button>}
      {area&&!preview&&!demo&&config&&<WeatherChannels config={config} owner={owner}/>}
    </div>}
  </section>;
}
