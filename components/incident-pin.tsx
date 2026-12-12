'use client';

import {useRef,useState} from 'react';
import {ChevronRight,Map,MapPin} from 'lucide-react';
import {Modal} from './modal';
import {LocationSearch,PinDetails,formatPin,placeSubtitle,type LocationChoice,type SelectionPin} from './location-search';
import type IncidentPinMap from './incident-pin-map';

const pinSuffix=/(?: · )?Reported pin \((-?\d+\.\d+), (-?\d+\.\d+)\)$/;
function valid(lat:number,lon:number) {
  return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
}

export function IncidentPin({value,onChange,disabled,demo}:{value:string;onChange:(value:string)=>void;disabled:boolean;demo:boolean}) {
  const [open,setOpen]=useState(false),[loading,setLoading]=useState(false);
  const [choice,setChoice]=useState<LocationChoice|null>(null);
  const [latitude,setLatitude]=useState(''),[longitude,setLongitude]=useState('');
  const [error,setError]=useState(''),[status,setStatus]=useState('');
  const [Picker,setPicker]=useState<typeof IncidentPinMap|null>(null);
  const active=useRef(0);
  const trigger=useRef<HTMLButtonElement>(null);
  const match=value.match(pinSuffix);
  const existing:SelectionPin|undefined=match&&valid(+match[1],+match[2])?{point:[+match[1],+match[2]],source:'map'}:undefined;
  const devicePreview=demo&&choice?.pin?.source==='device';

  function close() {
    active.current++;setLoading(false);setOpen(false);setPicker(null);setError('');
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  function apply(label:string,point?:SelectionPin['point']) {
    const next=[label,point?'Reported pin ('+formatPin(point)+')':''].filter(Boolean).join(' · ');
    if(next.length>160)return 'Shorten the landmark so the location fits in your report.';
    onChange(next);setStatus(point?'Pin added to the reported location. Check it before submitting.':'Location added to your report.');
    close();return '';
  }
  function chosenLabel() {
    if(!choice||choice.pin)return value.replace(pinSuffix,'').trim();
    return [...new Set([choice.name,choice.district,choice.state,choice.postcode].filter(Boolean))].join(', ');
  }
  async function openMap() {
    if(!navigator.onLine){setError('The map needs a connection. You can still enter a landmark or coordinates.');return;}
    const id=++active.current;
    setError('');setLoading(true);
    try {const module=await import('./incident-pin-map');if(id===active.current)setPicker(()=>module.default);}
    catch {if(id===active.current)setError('The map could not open. Try again or enter a landmark.');}
    finally {if(id===active.current)setLoading(false);}
  }
  return <div className="incident-location-entry">
    <button ref={trigger} type="button" className="loc-report-trigger" aria-haspopup="dialog" disabled={disabled} onClick={()=>{
      setOpen(true);setChoice(null);setError('');setStatus('');setLatitude('');setLongitude('');
    }}><MapPin aria-hidden="true"/><span>{value?'Change incident location':'Choose incident location'}</span><ChevronRight aria-hidden="true"/></button>
    {status&&<p role="status">{status}</p>}
    {open&&!disabled&&<Modal title="Choose incident location" locationPicker onClose={close}>
      <div className="loc-body">
        <p className="loc-intro">Where did the incident happen?</p>
        {choice?<><div className="loc-selection"><MapPin aria-hidden="true"/><span><strong>{choice.name}</strong>
          <small>{placeSubtitle(choice)}</small></span>
          <button type="button" onClick={()=>{setChoice(null);setError('');}}>Change</button></div>
          {choice.pin&&<><PinDetails pin={choice.pin}/><p className="loc-meta">{devicePreview?'Your device pin is a private preview. Choose the sample location to try a demo report.':'Use this position only if you are at the incident.'}</p></>}
          {!devicePreview&&<button type="button" className="loc-primary" onClick={()=>setError(apply(chosenLabel(),choice.pin?.point))}>Use this location</button>}
        </>:<LocationSearch demo={demo} forArea={false} onPick={place=>{setChoice(place);setError('');}}/>}
        {!devicePreview&&<button type="button" className="loc-map-link" disabled={loading} onClick={openMap}><Map aria-hidden="true"/><span>{loading?'Opening map…':choice?'Refine on map':'Select on map'}</span><ChevronRight aria-hidden="true"/></button>}
        {!choice&&<details className="loc-browse"><summary>Enter coordinates</summary><div className="loc-coordinates">
          <label>Incident latitude<input inputMode="decimal" value={latitude} onChange={e=>setLatitude(e.target.value)}/></label>
          <label>Incident longitude<input inputMode="decimal" value={longitude} onChange={e=>setLongitude(e.target.value)}/></label></div>
          <button type="button" className="loc-text-action" disabled={!latitude.trim()||!longitude.trim()} onClick={()=>{
            const lat=Number(latitude),lon=Number(longitude);
            if(!valid(lat,lon)){setError('Enter valid latitude and longitude.');return;}
            setError(apply(chosenLabel(),[lat,lon]));
          }}>Use entered coordinates</button></details>}
        {error&&<p className="loc-error" role="alert">{error}</p>}
      </div></Modal>}
    {Picker&&open&&!disabled&&<Picker existing={choice?choice.pin:existing} initialCenter={choice?.center}
      demo={demo} onClose={()=>setPicker(null)} onConfirm={pin=>apply(chosenLabel(),pin.point)}/>}
  </div>;
}
