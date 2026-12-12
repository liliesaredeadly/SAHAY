'use client';

import {useEffect, useRef, useState} from 'react';
import {LocateFixed} from 'lucide-react';
import {createClient} from '../lib/supabase/browser';
import type {DisasterDomain, Incident, Severity} from '../types/domain';
import {humanise, severityNames} from './domain-format';
import {useWorkspace} from './workspace-provider';
import type {SavedArea} from './citizen-area';

interface NearbyReport {category: DisasterDomain | null; severity: Severity | null; distance_band: 2 | 5 | 10;}
const distanceLabels = {2: 'Within 2 km', 5: '2–5 km away', 10: '5–10 km away'};

// The public demo uses a fictional observer in Kolkata, independent of the device.
function demoNearby(incidents: Incident[]): NearbyReport[] {
  const radians = Math.PI / 180;
  const lat = 22.59, lon = 88.37;
  return incidents.flatMap(incident => {
    if (incident.status !== 'active' || incident.verificationStatus !== 'confirmed' || !incident.locationVerified
      || incident.canonicalIncidentId || incident.latitude === null || incident.longitude === null) return [];
    const a = Math.sin((incident.latitude - lat) * radians / 2) ** 2 + Math.cos(lat * radians)
      * Math.cos(incident.latitude * radians) * Math.sin((incident.longitude - lon) * radians / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(Math.min(1, a)));
    const distance_band: NearbyReport['distance_band'] = km <= 2 ? 2 : km <= 5 ? 5 : 10;
    return km <= 10 ? [{km, report: {category: incident.disasterDomain, severity: incident.severity, distance_band}}] : [];
  }).sort((a,b) => a.km - b.km).slice(0,30).map(item => item.report);
}

export function NearbyReports({area=null}:{area?:SavedArea|null}={}) {
  const {demo, incidents} = useWorkspace();
  const [reports, setReports] = useState<NearbyReport[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function findNearby(useSaved=false) {
    if (demo) {setReports(demoNearby(incidents)); return;}
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setReports(null);
    setError('');
    setBusy(true);
    try {
      if (!useSaved && !navigator.geolocation) throw new Error('Location is unavailable in this browser.');
      const coords = useSaved && area?.latitude!=null && area.longitude!=null ? {latitude:area.latitude,longitude:area.longitude} : (await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, err => reject(new Error(err.code === 1
          ? 'Location access is off. Allow location for SAHAY in your browser and try again.'
          : 'Your device could not find your location. Try again.')),
        {enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000}))).coords;
      if (controller.signal.aborted) return;
      const {data, error: failure} = await createClient().rpc('nearby_citizen_reports', {
        p_latitude: Number(coords.latitude.toFixed(2)),
        p_longitude: Number(coords.longitude.toFixed(2)),
      }).abortSignal(controller.signal);
      if (failure) throw new Error('Nearby reports could not be loaded. Try again.');
      if (!controller.signal.aborted) setReports(data ?? []);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Nearby reports are unavailable.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="citizen-reports nearby-reports" aria-labelledby="nearby-heading">
    <header><h2 id="nearby-heading">Nearby reports</h2>
      <button type="button" onClick={() => void findNearby()} disabled={busy}>
        <LocateFixed aria-hidden="true"/>{busy ? 'Finding reports…' : demo ? 'Use demo location' : 'Use my location'}
      </button>
    </header>
    {!demo && area?.latitude!=null && area.longitude!=null && <button type="button" disabled={busy} onClick={()=>void findNearby(true)}>Use saved area</button>}
    <p>{demo ? 'Explore confirmed incidents within 10 km of the demo location in Kolkata.'
      : 'See confirmed incidents within about 10 km. Only your approximate location is sent for this search.'}</p>
    {error && <p role="alert">{error}</p>}
    <div role="status">{reports && (reports.length ? <ul>{reports.map((report, index) =>
      <li key={index}><strong>{report.category && report.category !== 'other' ? humanise(report.category) : 'Incident'} report</strong>
        <div className="receipt-meta"><span>{distanceLabels[report.distance_band]}</span>
          <span>{report.severity ? severityNames[report.severity] : 'Severity unknown'}</span></div>
      </li>)}</ul> : <p>No verified active reports in this area.</p>)}</div>
  </section>;
}
