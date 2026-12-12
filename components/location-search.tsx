'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronRight,LocateFixed,MapPin,Search,X} from 'lucide-react';
import {districtMatches,mapsUrl,type Place} from '../domains/locations/places';
import {resolveWeatherArea} from '../domains/weather/areas';
import {errorMessage,request} from '../hooks/api';
import './location-picker.css';

export interface SelectionPin {
  point:[number,number];
  source:'device'|'map'|'sample';
  accuracy?:number;
}

export interface LocationChoice extends Place {
  pin?:SelectionPin;
}

const permissionDenied=1;
const positionTimeout=3;

class DevicePositionError extends Error {
  constructor(readonly code:number) {
    const fallback=' Search by area or PIN code, or select a pin on the map.';
    super(code===permissionDenied?'Location access is off. Allow location in your browser settings.'+fallback:
      code===positionTimeout?'Location took too long.'+fallback:'Your device could not find its position.'+fallback);
  }
}

function readDevicePosition(enableHighAccuracy:boolean,timeout:number) {
  let timer:ReturnType<typeof setTimeout>|undefined;
  const reading=new Promise<GeolocationPosition>((resolve,reject)=>{
    // The browser's timeout can exclude time spent waiting for permission or visibility.
    timer=setTimeout(()=>reject(new DevicePositionError(positionTimeout)),timeout);
    navigator.geolocation.getCurrentPosition(resolve,error=>reject(new DevicePositionError(error.code)),
      {enableHighAccuracy,maximumAge:0,timeout});
  });
  return reading.finally(()=>clearTimeout(timer));
}

function accuracyOf({coords:{accuracy}}:GeolocationPosition) {
  return Number.isFinite(accuracy)&&accuracy>=0?accuracy:Infinity;
}

export async function detectLocation(isCurrent=()=>true):Promise<SelectionPin> {
  if(!navigator.geolocation)throw Error('Location is unavailable on this device. Search for your area or select a pin on the map.');
  const quick=await readDevicePosition(false,3_500).catch((error:unknown)=>{
    if(!(error instanceof DevicePositionError)||error.code===permissionDenied)throw error;
    return null;
  });
  let fix=quick;
  if(!quick||accuracyOf(quick)>25){
    if(!isCurrent())throw new DOMException('Location lookup cancelled.','AbortError');
    try {
      const precise=await readDevicePosition(true,5_500);
      if(!quick||accuracyOf(precise)<=accuracyOf(quick))fix=precise;
    } catch(error) {
      if(!quick||!(error instanceof DevicePositionError)||error.code===permissionDenied)throw error;
    }
  }
  if(!fix)throw new DevicePositionError(positionTimeout);
  const {latitude,longitude,accuracy}=fix.coords;
  return {point:[latitude,longitude],source:'device',
    accuracy:Number.isFinite(accuracy)&&accuracy>=0?accuracy:undefined};
}

export function formatPin([latitude,longitude]:SelectionPin['point']) {
  return latitude.toFixed(6)+', '+longitude.toFixed(6);
}

export function deviceAccuracy(pin:SelectionPin) {
  if(pin.source!=='device')return '';
  return pin.accuracy===undefined?'Device accuracy unavailable.':'Estimated accuracy ±'+Math.ceil(pin.accuracy)+' m.';
}

export function PinDetails({pin}:{pin:SelectionPin}) {
  const accuracy=deviceAccuracy(pin);
  return <div className="loc-pin-details">
    <div role="status"><strong>{formatPin(pin.point)}</strong>
      {accuracy&&<small>{accuracy}{(pin.accuracy??0)>100?' Move the pin on the map if it misses your location.':''}</small>}
    </div>
    <a href={mapsUrl(...pin.point)} target="_blank" rel="noopener noreferrer">View pin in Google Maps ↗</a>
  </div>;
}

export function placeSubtitle(place:Place) {
  return [...new Set([place.district!==place.name?place.district:'',place.state,place.postcode].filter(Boolean))].join(' · ');
}

export function LocationSearch({demo,forArea,onPick}:{demo:boolean;forArea:boolean;onPick:(place:LocationChoice)=>void}) {
  const [query,setQuery]=useState('');
  const [response,setResponse]=useState<{key:string;places:Place[];failed:boolean}|null>(null);
  const [detecting,setDetecting]=useState(false),[error,setError]=useState('');
  const generation=useRef(0), input=useRef<HTMLInputElement>(null);
  useEffect(()=>()=>{generation.current++;},[]);
  const term=query.trim();
  const districts=useMemo(()=>term.length>=2?districtMatches(term):[],[term]);
  useEffect(()=>{
    if(term.length<2)return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try {
        const {places}=await request<{places:Place[]}>('/api/locations?q='+encodeURIComponent(term),{signal:controller.signal});
        if(!controller.signal.aborted)setResponse({key:term,places,failed:false});
      } catch {if(!controller.signal.aborted)setResponse({key:term,places:[],failed:true});}
    },180);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[term]);
  const current=response?.key===term?response:null;
  const postal=(current?.places??[]).flatMap(place=>{
    if(!forArea)return [place];
    const area=resolveWeatherArea(place.district,place.state);
    return area?[{...place,state:area.state,district:area.district}]:[];
  });
  const places=[...districts,...postal];
  function type(value:string) {
    generation.current++;setDetecting(false);setError('');setQuery(value);
  }
  async function detect() {
    const id=++generation.current;
    setError('');setDetecting(true);
    try {
      const pin=await detectLocation(()=>id===generation.current);
      if(id===generation.current)onPick({name:'Current device location',state:'',district:'',pin});
    }
    catch(cause){if(id===generation.current)setError(errorMessage(cause));}
    finally{if(id===generation.current)setDetecting(false);}
  }
  return <div className="loc-search">
    <button type="button" className="loc-detect" onClick={detect} disabled={detecting}>
      <LocateFixed aria-hidden="true"/><span>{detecting?'Detecting…':'Detect my location'}</span>
    </button>
    <div className="loc-or"><span>or</span></div>
    <div className="loc-input"><Search aria-hidden="true"/><input ref={input} type="text" autoComplete="off"
      aria-label="Search area or PIN code" placeholder="Search area or PIN code" maxLength={80} value={query}
      onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/>
      {query&&<button type="button" aria-label="Clear search" onClick={()=>{type('');input.current?.focus();}}><X/></button>}
    </div>
    {error&&<p className="loc-error" role="alert">{error}</p>}
    {demo&&!forArea&&<button type="button" className="loc-text-action loc-sample" onClick={()=>onPick({
      name:'Sample location in Kolkata',state:'West Bengal',district:'Kolkata',pin:{point:[22.594,88.365],source:'sample'}
    })}>Use sample location</button>}
    {term.length>=2&&<div className="loc-results">
      <p className="loc-meta" role="status">{places.length?'Matching places':!current?'Searching…':current.failed?'Postal search unavailable. Try a district name.':'No matching places found.'}</p>
      {places.map(place=><button type="button" className="loc-row" key={[place.name,place.postcode,place.district,place.state].join('/')}
        onClick={()=>onPick(place)}><MapPin aria-hidden="true"/><span><strong>{place.name}</strong><small>{placeSubtitle(place)}</small></span><ChevronRight aria-hidden="true"/></button>)}
      {!forArea&&<button type="button" className="loc-text-action" onClick={()=>onPick({name:term,state:'',district:''})}>Use “{term}” as a landmark</button>}
      {postal.length>0&&<small className="loc-credit">Postal localities from <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a></small>}
    </div>}
  </div>;
}
