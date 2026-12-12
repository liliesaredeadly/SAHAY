'use client';

import {useCallback, useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {errorMessage} from '../hooks/api';
import {formatTime, formatTimestamp} from '../lib/dates';
import {createClient} from '../lib/supabase/browser';
import {mapsUrl} from '../domains/locations/places';
import type IncidentPinMap from './incident-pin-map';
import {ageOf, countdown} from './report-location-data';
import {
  readResponderLocation, shareResponderLocation, stopResponderLocation,
  visibleResponderMarker, type ResponderLocationMarker, type ResponderLocationState,
} from './responder-location-data';
import {Button} from './ui/button';
import {Input} from './ui/input';
import './report-location.css';
import './responder-location.css';

interface ResponderLocationProps {
  reportId: string;
  demo: boolean;
  active: boolean;
}
interface EditorProps extends ResponderLocationProps {expectedOwnerId: string}

const teamStatus = {on_the_way: 'On the way', arrived: 'Arrived'};
const noLocation = 'No responding team location is currently shared.';
const pollInterval = 5_000;

function useMarkerClock(marker: ResponderLocationMarker | null) {
  const [now, setNow] = useState(() => Date.now());
  const expiresAt = marker ? Date.parse(marker.expiresAt) : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const currentTime = Date.now();
    setNow(currentTime);
    if (expiresAt <= currentTime) return;
    const tick = () => setNow(Date.now());
    const clock = window.setInterval(tick, 1_000);
    const expiry = window.setTimeout(() => {
      window.clearInterval(clock);
      tick();
    }, expiresAt - currentTime);
    return () => {
      window.clearInterval(clock);
      window.clearTimeout(expiry);
    };
  }, [expiresAt]);
  return now;
}

export function ResponderLocationEditor(props: EditorProps) {
  return <EditorPanel key={`${props.expectedOwnerId}:${props.reportId}:${props.demo}:${props.active}`} {...props}/>;
}

function EditorPanel(props: EditorProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className="report-location responder-location">
    <button type="button" className="location-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      Share responding team location
    </button>
    <div id={id} hidden={!open}>
      {open && (props.demo ? <EditorForm {...props}/> : <StaffSessionEditor {...props}/>)}
    </div>
  </div>;
}

function StaffSessionEditor({expectedOwnerId, ...props}: EditorProps) {
  const [session, setSession] = useState<{matches: boolean | null; revision: number}>({matches: null, revision: 0});
  useEffect(() => {
    const {data: {subscription}} = createClient().auth.onAuthStateChange((_event, nextSession) => {
      const matches = nextSession?.user.id === expectedOwnerId;
      setSession(previous => ({matches, revision: previous.revision + (matches ? 0 : 1)}));
    });
    return () => subscription.unsubscribe();
  }, [expectedOwnerId]);

  if (session.matches === null) return <p role="status">Checking your control-room session…</p>;
  if (!session.matches) return <p role="status">Sign in with this control-room account to manage the team location.</p>;
  return <EditorForm key={session.revision} {...props}/>;
}

function draftFrom(marker?: ResponderLocationMarker | null) {
  return {
    teamName: marker?.teamName ?? '', status: marker?.status ?? 'on_the_way',
    latitude: marker ? String(marker.latitude) : '', longitude: marker ? String(marker.longitude) : '',
  };
}

function EditorForm({reportId, demo, active}: ResponderLocationProps) {
  const [draft, setDraft] = useState(() => draftFrom());
  const [confirmed, setConfirmed] = useState(false);
  const [shared, setShared] = useState<ResponderLocationState | null>(null);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState<'share' | 'stop' | null>(null);
  const [notice, setNotice] = useState('');
  const [readError, setReadError] = useState('');
  const [writeError, setWriteError] = useState('');
  const [mapError, setMapError] = useState('');
  const [mapLoading, setMapLoading] = useState(false);
  const [Picker, setPicker] = useState<typeof IncidentPinMap | null>(null);
  const mounted = useRef(false);
  const reading = useRef({generation: 0, pending: false});
  const writing = useRef(false);
  const edited = useRef(false);
  const lastVersion = useRef<number | null>(null);
  const now = useMarkerClock(shared?.marker ?? null);
  const point = visibleResponderMarker(shared?.marker ?? null, now);
  const latitude = Number(draft.latitude);
  const longitude = Number(draft.longitude);
  const validPoint = Boolean(draft.latitude && draft.longitude) &&
    Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  const canShare = active && online && shared !== null && !busy && confirmed && validPoint && Boolean(draft.teamName.trim());

  const read = useCallback(async (force = false) => {
    if (!navigator.onLine) {
      reading.current = {generation: reading.current.generation + 1, pending: false};
      setShared(null);
      setReadError('');
      if (!edited.current) setDraft(draftFrom());
      return;
    }
    if (writing.current || (reading.current.pending && !force)) return;
    const request = ++reading.current.generation;
    reading.current.pending = true;
    try {
      const next = await readResponderLocation(reportId, demo);
      if (request !== reading.current.generation) return;
      const changed = lastVersion.current !== null && next.version !== lastVersion.current;
      if (!edited.current || changed) {
        setDraft(draftFrom(next.marker));
        edited.current = false;
      }
      if (changed) {
        setConfirmed(false);
        setNotice('Team location changed. Review the latest details before sharing.');
      }
      lastVersion.current = next.version;
      setShared(next);
      setReadError('');
    } catch (cause) {
      if (request !== reading.current.generation) return;
      setShared(null);
      setConfirmed(false);
      setNotice('');
      if (!edited.current) setDraft(draftFrom());
      setReadError(errorMessage(cause));
    } finally {
      if (request === reading.current.generation) reading.current.pending = false;
    }
  }, [reportId, demo]);

  useEffect(() => {
    mounted.current = true;
    function connectionChanged() {
      setOnline(navigator.onLine);
      setConfirmed(false);
      void read(true);
    }
    function foreground() {
      if (!document.hidden) void read(true);
    }
    connectionChanged();
    const poll = window.setInterval(() => {if (!document.hidden) void read();}, pollInterval);
    document.addEventListener('visibilitychange', foreground);
    window.addEventListener('online', connectionChanged);
    window.addEventListener('offline', connectionChanged);
    return () => {
      mounted.current = false;
      reading.current = {generation: reading.current.generation + 1, pending: false};
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', foreground);
      window.removeEventListener('online', connectionChanged);
      window.removeEventListener('offline', connectionChanged);
    };
  }, [read]);

  function edit(change: Partial<typeof draft>) {
    edited.current = true;
    setDraft(previous => ({...previous, ...change}));
    setConfirmed(false);
    setNotice('');
  }

  async function openMap() {
    setMapError('');
    setMapLoading(true);
    try {
      const {default: MapPicker} = await import('./incident-pin-map');
      if (mounted.current) setPicker(() => MapPicker);
    } catch {
      if (mounted.current) setMapError('The map could not open. You can enter coordinates instead.');
    } finally {
      if (mounted.current) setMapLoading(false);
    }
  }

  async function changeLocation(action: 'share' | 'stop') {
    if (!shared || !navigator.onLine || writing.current || (action === 'share' && !canShare)) return;
    writing.current = true;
    reading.current = {generation: reading.current.generation + 1, pending: false};
    setBusy(action);
    setNotice('');
    setWriteError('');
    setConfirmed(false);
    let refresh = false;
    try {
      const next = action === 'stop' ? await stopResponderLocation(reportId, demo, shared.version) :
        await shareResponderLocation(reportId, demo, shared.version, {...draft, latitude, longitude, confirmed});
      if (!mounted.current) return;
      lastVersion.current = next.version;
      edited.current = false;
      setShared(navigator.onLine ? next : null);
      setDraft(draftFrom(next.marker));
      setNotice(action === 'stop' ? 'Team location sharing stopped.' : point ? 'Team location updated.' : 'Team location shared.');
    } catch (cause) {
      if (!mounted.current) return;
      setWriteError(errorMessage(cause));
      setShared(null);
      refresh = true;
    } finally {
      writing.current = false;
      if (mounted.current) {
        setBusy(null);
        if (refresh) void read();
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void changeLocation('share');
  }

  return <>
    <form className="location-controls" autoComplete="off" onSubmit={submit}>
      {demo && <p className="responder-demo">Synthetic demo · Use fictional team details and coordinates.</p>}
      <p>Share a manually confirmed team position with this report’s owner for up to 30 minutes.</p>
      {!active && <p>This report is closed. You can only stop sharing.</p>}
      {!online ? <p className="location-connection" role="status">Offline. {active && 'You can still enter coordinates. '}Connect to share or stop sharing.</p> :
        readError ? <div><p role="alert">{readError}</p><Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void read(true)}>Retry</Button></div> :
          !shared && <p role="status">Checking the current share…</p>}
      {point && <p>Current share expires at <time dateTime={point.expiresAt}>{formatTime(point.expiresAt)}</time>.</p>}
      {active && <fieldset className="responder-fields" disabled={Boolean(busy)}>
        <label>Team name<Input value={draft.teamName} maxLength={80} required onChange={event => edit({teamName: event.target.value})}/></label>
        <label>Team status<select className="select-input" value={draft.status} onChange={event => edit({status: event.target.value === 'arrived' ? 'arrived' : 'on_the_way'})}>
          <option value="on_the_way">On the way</option><option value="arrived">Arrived</option>
        </select></label>
        <div className="responder-coordinates">
          <label>Latitude<Input type="number" inputMode="decimal" step="any" min={-90} max={90} required value={draft.latitude} onChange={event => edit({latitude: event.target.value})}/></label>
          <label>Longitude<Input type="number" inputMode="decimal" step="any" min={-180} max={180} required value={draft.longitude} onChange={event => edit({longitude: event.target.value})}/></label>
        </div>
        {draft.latitude && draft.longitude && !validPoint && <p role="alert">Enter latitude from −90 to 90 and longitude from −180 to 180.</p>}
        <Button type="button" size="sm" variant="outline" aria-haspopup="dialog" disabled={!online || mapLoading} onClick={() => void openMap()}>
          {mapLoading ? 'Opening map…' : 'Select on map'}
        </Button>
        {mapError && <p role="alert">{mapError}</p>}
        <label className="responder-confirm"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>I confirmed this team is responding</label>
      </fieldset>}
      <div className="location-actions">
        {active && <Button type="submit" size="sm" disabled={!canShare}>{busy === 'share' ? 'Saving…' : point ? 'Update location' : 'Share location'}</Button>}
        {(point || !active || busy === 'stop') && <Button type="button" size="sm" variant="outline" disabled={!online || !shared || Boolean(busy)} onClick={() => void changeLocation('stop')}>
          {busy === 'stop' ? 'Stopping…' : 'Stop sharing'}
        </Button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {writeError && <p role="alert">{writeError}</p>}
    </form>
    {Picker && <Picker forResponder demo={demo} existing={validPoint ? {point: [latitude, longitude], source: 'map'} : undefined}
      onClose={() => setPicker(null)} onConfirm={({point: [lat, lng]}) => {
        edit({latitude: String(lat), longitude: String(lng)});
        return '';
      }}/>}
  </>;
}

type ReadResult = {status: 'loading' | 'offline' | 'failed'} | {status: 'ready'; marker: ResponderLocationMarker | null};

export function ResponderLocationView(props: ResponderLocationProps) {
  return <ViewerPanel key={`${props.reportId}:${props.demo}:${props.active}`} {...props}/>;
}

function ViewerPanel({reportId, demo, active}: ResponderLocationProps) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ReadResult>({status: 'loading'});
  const id = useId();
  const marker = active && open && result.status === 'ready' ? result.marker : null;
  const now = useMarkerClock(marker);
  const point = visibleResponderMarker(marker, now);

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    let generation = 0;
    let pending = false;
    function offline() {
      generation++;
      pending = false;
      setResult({status: 'offline'});
    }
    async function read(force = false) {
      if (!navigator.onLine) {offline(); return;}
      if (pending && !force) return;
      pending = true;
      const request = ++generation;
      try {
        const state = await readResponderLocation(reportId, demo);
        if (mounted && request === generation) setResult({status: 'ready', marker: state.marker});
      } catch {
        if (mounted && request === generation) setResult({status: 'failed'});
      } finally {
        if (request === generation) pending = false;
      }
    }
    function foreground() {
      if (!document.hidden) void read(true);
    }
    const reconnect = () => void read(true);
    void read();
    const poll = open ? window.setInterval(() => {if (!document.hidden) void read();}, pollInterval) : undefined;
    document.addEventListener('visibilitychange', foreground);
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', offline);
    return () => {
      mounted = false;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', foreground);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', offline);
    };
  }, [active, demo, reportId, open]);

  return <div className="report-location responder-location">
    <button type="button" className="location-toggle" aria-expanded={open} aria-controls={id} onClick={() => {
      if (!open) setResult({status: 'loading'});
      setOpen(!open);
    }}>Private responding team location</button>
    <div id={id} hidden={!open}>
      {open && <div className="location-controls">
        {demo && <p className="responder-demo">Synthetic demo · Fictional team location.</p>}
        {!active ? <p>{noLocation}</p> : result.status === 'loading' ? <p role="status">Checking for a team location…</p> :
          result.status === 'offline' ? <p role="status">Offline. Team location unavailable until you reconnect.</p> :
          result.status === 'failed' ? <p role="status">Team location unavailable. Checking again shortly.</p> :
          point ? <>
            <p className="responder-team"><strong dir="auto">{point.teamName}</strong><span>{teamStatus[point.status]}</span></p>
            <p>Control-room update <time dateTime={point.updatedAt}>{formatTimestamp(point.updatedAt)}</time> · {ageOf(point.updatedAt, now)}</p>
            <p>Expires at <time dateTime={point.expiresAt}>{formatTime(point.expiresAt)}</time> · {countdown(Date.parse(point.expiresAt), now)} remaining</p>
            <a href={mapsUrl(point.latitude, point.longitude)} target="_blank" rel="noopener noreferrer">Open team position in Google Maps ↗</a>
            <small>Opening Google Maps sends this position to Google.</small>
          </> : <p>{noLocation}</p>}
      </div>}
    </div>
  </div>;
}
