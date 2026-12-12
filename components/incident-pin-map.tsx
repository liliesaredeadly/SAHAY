'use client';

import {useEffect,useId,useRef,useState,type RefObject} from 'react';
import type {LatLngTuple,Map as LeafletMap,Point} from 'leaflet';
import {MapContainer,TileLayer,useMapEvents} from 'react-leaflet';
import {MapPin} from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import {Modal} from './modal';
import {Button} from './ui/button';
import {detectLocation,deviceAccuracy,formatPin,type SelectionPin} from './location-search';
import {errorMessage} from '../hooks/api';

interface PickerProps {
  existing?: SelectionPin;
  initialCenter?:LatLngTuple;
  demo: boolean;
  forArea?:boolean;
  forResponder?:boolean;
  onConfirm: (pin:SelectionPin)=>string;
  onClose: ()=>void;
}

function MapInput({onPick,onMove,onUnavailable,instructions,label,tilesReady,centering}:{
  onPick:(point:SelectionPin['point'])=>void;onMove:()=>void;onUnavailable:()=>void;instructions:string;label:string;tilesReady:number;
  centering:RefObject<boolean>;
}) {
  const pending=useRef(false);
  const moving=useRef(false);
  const map = useMapEvents({
    click(event) {
      if(pickAt(event.containerPoint))map.panTo(event.latlng,{animate:false});
    },
    dragstart:beginMove,
    zoomstart:beginMove,
    moveend(){
      moving.current=false;
      if(centering.current)pending.current=false;
      if(pending.current)pickAt(map.getSize().divideBy(2));
    },
    keydown(event) {
      if(event.originalEvent.target===map.getContainer()&&event.originalEvent.key.startsWith('Arrow')){
        pending.current=true;onMove();
      }
      if (event.originalEvent.key !== 'Enter' || event.originalEvent.target !== map.getContainer()) return;
      event.originalEvent.preventDefault();
      pickAt(map.getSize().divideBy(2));
    },
  });
  function beginMove() {
    if(centering.current)return;
    pending.current=true;moving.current=true;onMove();
  }
  function pickAt(point:Point) {
    const element = map.getContainer();
    const bounds = element.getBoundingClientRect();
    const x = bounds.left + point.x, y = bounds.top + point.y;
    const tiles = element.querySelectorAll<HTMLImageElement>('.leaflet-tile-loaded');
    const visible = Array.from(tiles).some(tile => {
      const box = tile.getBoundingClientRect();
      return tile.naturalWidth > 0 && x >= box.left && x < box.right && y >= box.top && y < box.bottom;
    });
    if (!visible) {onUnavailable();return false;}
    const {lat,lng} = map.containerPointToLatLng(point).wrap();
    onPick([lat,lng]);
    pending.current=false;
    return true;
  }
  useEffect(()=>{
    if(pending.current && !moving.current && tilesReady)pickAt(map.getSize().divideBy(2));
  },[tilesReady]);
  useEffect(() => {
    const element = map.getContainer();
    element.setAttribute('role','region');
    element.setAttribute('aria-label',label);
    element.setAttribute('aria-describedby',instructions);
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(element);
    return () => observer.disconnect();
  },[map,instructions,label]);
  return null;
}

export default function IncidentPinMap({existing,initialCenter,demo,forArea=false,forResponder=false,onConfirm,onClose}:PickerProps) {
  const [pin,setPin] = useState<SelectionPin|null>(existing??null);
  const [error,setError] = useState('');
  const [tileError,setTileError] = useState(false);
  const [tilesReady,setTilesReady]=useState(0);
  const [locating,setLocating] = useState(false);
  const map = useRef<LeafletMap|null>(null);
  const centering=useRef(false);
  const locateRequest=useRef(0);
  const instructions = useId();
  const sampleView=demo&&!forArea;
  const title=forResponder?'Select responding team location':forArea?'Select your location':'Select incident location';
  const label=forResponder?'Responding team location map':forArea?'Your location map':'Incident location map';
  const site=forResponder?'the confirmed team position':forArea?'your location':'the incident site';
  const fallback=forResponder?'enter coordinates':'enter a landmark or coordinates';
  const center:LatLngTuple = existing?.point ?? initialCenter ?? (sampleView ? [22.57,88.36] : [22.5,79]);

  function select(pin:SelectionPin|null) {
    locateRequest.current++;
    setLocating(false);
    setPin(pin);
    setError('');
  }

  async function findPhone() {
    const requestId=++locateRequest.current;
    setLocating(true);
    setError('');
    try {
      const fix=await detectLocation(()=>Boolean(map.current)&&requestId===locateRequest.current);
      if(!map.current||requestId!==locateRequest.current)return;
      // Recentring triggers Leaflet move events. Keep the original device fix through the move.
      centering.current=true;
      try{map.current.setView(fix.point,16,{animate:false});}
      finally{centering.current=false;}
      setPin(fix);
    } catch(error) {
      if(map.current&&requestId===locateRequest.current)setError(errorMessage(error));
    } finally {
      if(map.current&&requestId===locateRequest.current)setLocating(false);
    }
  }

  function confirm() {
    if (!pin) return;
    const message = onConfirm(pin);
    if (message) setError(message);
    else onClose();
  }

  return <Modal title={title} onClose={onClose} locationPicker>
    <div className="modal-content incident-picker">
      <p id={instructions}>Move the map under the pin, or tap {site}. Use arrow keys and Enter with a keyboard.</p>
      <div className="incident-picker-frame">
        <MapContainer ref={map} center={center} zoom={existing?17:initialCenter||sampleView?13:4} minZoom={2} maxZoom={19} scrollWheelZoom>
          <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" referrerPolicy="origin"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            eventHandlers={{loading:()=>setTileError(false),tileerror:()=>setTileError(true),load:()=>setTilesReady(i=>i+1)}}/>
          <MapInput onPick={point=>select({point,source:'map'})} onMove={()=>select(null)} onUnavailable={()=>setError(forResponder?'This part of the map is unavailable. Try again when it loads or enter coordinates.':'This part of the map is unavailable. Try again when it loads or enter a landmark.')} instructions={instructions} label={label} tilesReady={tilesReady} centering={centering}/>
        </MapContainer>
        <span className="incident-picker-fixed-pin" aria-hidden="true"><MapPin fill="#176747" stroke="white" size={36}/></span>
      </div>
      {tileError && <p role="status">Some map tiles could not load. If the site is unclear, cancel and {fallback}.</p>}
      {!forResponder && !sampleView && <Button type="button" variant="outline" disabled={locating} onClick={findPhone}>{locating?'Locating…':'Center map on my phone'}</Button>}
      <div role="status">
        <p>{pin?'Selected pin · '+formatPin(pin.point):'Choose a point to enable confirmation.'}</p>
        {pin?.source==='device'&&<p>{deviceAccuracy(pin)}</p>}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="modal-footer">
      <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
      <Button type="button" disabled={!pin||locating} onClick={confirm}>Confirm pin</Button>
    </div>
  </Modal>;
}
