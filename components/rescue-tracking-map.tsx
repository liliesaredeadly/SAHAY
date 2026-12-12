'use client';

import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {latLngBounds, type LatLngTuple} from 'leaflet';
import {Circle, CircleMarker, MapContainer, TileLayer, Tooltip, useMapEvents} from 'react-leaflet';
import type {RescuePoint, RescueTrackingState} from '../types/rescue-tracking';
import 'leaflet/dist/leaflet.css';

interface MapProps {
  team: RescuePoint | null;
  victim: RescuePoint | null;
  destination: RescueTrackingState['destination'];
  teamName: string;
}
const teamColor = '#195cad';
const ownerColor = '#8b3075';
const destinationColor = '#555b61';

function GPSMarker({point, color, label}: {point: RescuePoint; color: string; label: string}) {
  const {latitude, longitude, capturedAt, startedAt, sessionId} = point;
  const [position, setPosition] = useState<LatLngTuple>([latitude, longitude]);
  const last = useRef(point);
  useLayoutEffect(() => {
    const previous = last.current;
    last.current = point;
    const end: LatLngTuple = [latitude, longitude];
    const interpolate = previous.startedAt === startedAt && previous.sessionId === sessionId &&
      Date.parse(previous.capturedAt) < Date.parse(capturedAt) && Math.abs(previous.longitude - longitude) < 180 &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!interpolate) {setPosition(end); return;}
    const start = performance.now();
    let frame = 0;
    const draw = (time: number) => {
      const fraction = Math.min(1, Math.max(0, (time - start) / 280));
      setPosition([previous.latitude + (latitude - previous.latitude) * fraction,
        previous.longitude + (longitude - previous.longitude) * fraction]);
      if (fraction < 1) frame = window.requestAnimationFrame(draw);
    };
    frame = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(frame);
  }, [latitude, longitude, capturedAt, startedAt, sessionId]);
  return <>
    <Circle center={position} radius={point.accuracy} pathOptions={{color, fillColor: color, weight: 1, opacity: .6, fillOpacity: .11}} interactive={false}/>
    <CircleMarker center={position} radius={7} pathOptions={{color: 'white', weight: 2, fillColor: color, fillOpacity: 1}}>
      <Tooltip permanent direction="top" offset={[0, -7]}>{label}</Tooltip>
    </CircleMarker>
  </>;
}

function Viewport({team, victim, destination, follow, recenter, onUserMove}: MapProps & {
  follow: boolean; recenter: number; onUserMove: () => void;
}) {
  const automatic = useRef(false);
  const map = useMapEvents({
    movestart() {if (!automatic.current) onUserMove();},
    zoomstart() {if (!automatic.current) onUserMove();},
  });
  const teamLat = team?.latitude, teamLon = team?.longitude;
  const otherLat = victim?.latitude ?? destination?.latitude, otherLon = victim?.longitude ?? destination?.longitude;
  const lastRecenter = useRef(recenter);
  useEffect(() => {
    if (!follow && lastRecenter.current === recenter) return;
    lastRecenter.current = recenter;
    const bounds = latLngBounds([]);
    if (teamLat !== undefined && teamLon !== undefined) bounds.extend([teamLat, teamLon]);
    if (otherLat !== undefined && otherLon !== undefined) bounds.extend([otherLat, otherLon]);
    if (!bounds.isValid()) return;
    automatic.current = true;
    try {map.fitBounds(bounds, {animate: false, padding: [35, 50], maxZoom: 16});}
    finally {automatic.current = false;}
  }, [map, teamLat, teamLon, otherLat, otherLon, follow, recenter]);
  useEffect(() => {
    const container = map.getContainer();
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label', 'Read-only rescue tracking map');
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      automatic.current = true;
      try {map.invalidateSize({pan: false});}
      finally {automatic.current = false;}
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);
  return null;
}

export default function RescueTrackingMap(props: MapProps) {
  const {team, victim, destination, teamName} = props;
  const [follow, setFollow] = useState(true);
  const [recenter, setRecenter] = useState(0);
  const [tileError, setTileError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onUserMove = useCallback(() => setFollow(false), []);
  const first = team ?? victim ?? destination;
  if (!first) return null;
  return <div className="rescue-map">
    <MapContainer center={[first.latitude, first.longitude]} zoom={15} scrollWheelZoom={false} zoomAnimation={false} fadeAnimation={false}>
      <TileLayer key={attempt} url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" referrerPolicy="origin"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        eventHandlers={{tileerror: () => setTileError(true)}}/>
      <Viewport {...props} {...{follow, recenter, onUserMove}}/>
      {team && <GPSMarker point={team} color={teamColor} label={teamName}/>}
      {victim && <GPSMarker point={victim} color={ownerColor} label="Report owner"/>}
      {destination && <CircleMarker center={[destination.latitude, destination.longitude]} radius={7}
        pathOptions={{color: 'white', weight: 2, fillColor: destinationColor, fillOpacity: 1}}>
        <Tooltip permanent direction="top" offset={[0, -7]}>Incident destination</Tooltip>
      </CircleMarker>}
    </MapContainer>
    {tileError && <div className="rescue-map-error" role="status"><span>Map tiles could not load. Location details are available above.</span>
      <button type="button" onClick={() => {setTileError(false); setAttempt(n => n + 1);}}>Retry tiles</button></div>}
    <div className="rescue-map-tools">
      <button type="button" aria-pressed={follow} onClick={() => setFollow(!follow)}>Follow locations</button>
      <button type="button" onClick={() => setRecenter(n => n + 1)}>Recenter map</button>
    </div>
  </div>;
}
