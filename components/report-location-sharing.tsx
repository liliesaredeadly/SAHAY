'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {MapPin} from 'lucide-react';
import {createClient} from '../lib/supabase/browser';
import {ageOf, countdown, liveDuration, pendingStops, readLocation, readRemovalHandle, rememberStop, retryStops,
  saveRemovalHandle, stopLocation, visibleMarker, writeFix, type Consent, type Fix, type RemovalHandle,
  type ShareMode, type ShareState, type StopIntent} from './report-location-data';
import './report-location.css';

export function ReportLocationRevocations({ownerId, demo}: {ownerId: string; demo: boolean}) {
  useEffect(() => {
    if (demo) return;
    const retry = () => {if (navigator.onLine) void retryStops(ownerId);};
    retry();
    window.addEventListener('online', retry);
    const timer = window.setInterval(retry, 15_000);
    return () => {window.removeEventListener('online', retry); window.clearInterval(timer);};
  }, [ownerId, demo]);
  return null;
}

interface Session extends Consent {
  watch?: number;
  watchGeneration: number;
  deliveryEpoch: number;
  timer?: number;
  sending: boolean;
  acknowledged: boolean;
  lastAttempt: number;
  lastUpload: number;
  controller: AbortController;
  oneTimeFix?: Fix;
}
function clearWatch(s: Session) {
  s.watchGeneration++;
  if (s.watch !== undefined) {navigator.geolocation.clearWatch(s.watch); s.watch = undefined;}
}
function release(s: Session) {clearWatch(s); window.clearInterval(s.timer); s.controller.abort(); s.oneTimeFix = undefined;}

export function ReportLocationSharing({reportId, ownerId, demo}: {reportId: string; ownerId: string; demo: boolean}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ShareState | null>(null);
  const [removal, setRemoval] = useState<RemovalHandle | null>(null);
  const [local, setLocal] = useState<Consent | null>(null);
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [readError, setReadError] = useState(false);
  const [accountMatches, setAccountMatches] = useState(demo);
  const session = useRef<Session | null>(null);
  const matches = useRef(demo);
  const signingOut = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);

  const load = useCallback(async () => {
    if (session.current || !matches.current) return;
    const id = ++generation.current;
    if (!demo && (!navigator.onLine || document.visibilityState==='hidden')) {setReadError(true); setState(null); return;}
    setReadError(false);
    try {
      const result = await readLocation(reportId, demo);
      if (mounted.current && matches.current && id === generation.current && (demo || navigator.onLine && document.visibilityState!=='hidden')) {
        setState(result);
        if (!demo) setRemoval(saveRemovalHandle(ownerId,reportId,result));
        setNow(Date.now());
      }
    } catch {
      if (mounted.current && id === generation.current) {
        setReadError(true);
        setState(null);
      }
    }
  }, [reportId, ownerId, demo]);

  const revoke = useCallback((intent: StopIntent) => {
    if (demo) return stopLocation(reportId, true, intent).then(() => {});
    rememberStop(ownerId, reportId, intent);
    if (navigator.onLine) return retryStops(ownerId);
    return Promise.resolve();
  }, [demo, reportId, ownerId]);

  useEffect(() => {
    mounted.current = true;
    signingOut.current=false;
    const connection = () => {
      setOnline(navigator.onLine);
      if (!demo && (!navigator.onLine || document.visibilityState==='hidden')) {
        ++generation.current;
        setState(null);
        if (session.current) {
          session.current.deliveryEpoch++;
          clearWatch(session.current);
          setMessage('Sharing paused—keep this page open and connected for fresh location updates.');
        }
      }
    };
    connection();
    const sync = (event: Event) => {
      if ((event as CustomEvent).detail?.reportId !== reportId) return;
      setPending(pendingStops(ownerId, reportId).length > 0);
      if (session.current?.id === (event as CustomEvent).detail.id) {
        release(session.current!);
        session.current = null;
        setLocal(null);
      }
      void load();
    };
    const leave = () => {
      const current = session.current;
      if (!current) return;
      release(current);
      session.current = null;
      ++generation.current;
      void revoke(current);
      if (mounted.current) {setLocal(null); setState(null); setMessage('Location sharing stopped.');}
    };
    const storage = (event: StorageEvent) => {
      const current = session.current;
      if (current && event.newValue !== null && event.key === 'sahay.location.stop.'+ownerId+'.'+reportId+'.'+current.id) {
        release(current);
        session.current = null;
        ++generation.current;
        setLocal(null); setState(null); setRemoval(null); setPending(true);
      } else if (event.newValue === null && event.key?.startsWith('sahay.location.stop.'+ownerId+'.'+reportId+'.')) {
        setPending(false);
        void load();
      }
    };
    const signOut = () => {
      signingOut.current=true;
      matches.current=false;
      ++generation.current;
      leave();
      setAccountMatches(false); setState(null); setRemoval(null);
    };
    const auth = !demo ? createClient().auth.onAuthStateChange((_event,nextSession) => {
      const nextMatches = !signingOut.current && nextSession?.user.id===ownerId;
      matches.current=nextMatches;
      setAccountMatches(nextMatches);
      if (!nextMatches) {
        leave();
        ++generation.current;
        setState(null); setRemoval(null); setReadError(true);
        setMessage("Sign in with this report's account to share its location.");
      }
    }).data.subscription : null;
    window.addEventListener('sahay-location-revoked', sync);
    window.addEventListener('pagehide', leave);
    window.addEventListener('sahay-before-signout',signOut);
    window.addEventListener('online', connection);
    window.addEventListener('offline', connection);
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', connection);
    return () => {
      mounted.current = false;
      window.removeEventListener('sahay-location-revoked', sync);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('sahay-before-signout',signOut);
      window.removeEventListener('online', connection);
      window.removeEventListener('offline', connection);
      window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', connection);
      auth?.unsubscribe();
      leave();
    };
  }, [demo, reportId, ownerId, revoke, load]);

  const expiresAt=state?.marker?.expiresAt;
  useEffect(() => {
    const end=Date.parse(expiresAt??'');
    if (!Number.isFinite(end)) return;
    const remaining=end-Date.now();
    if (remaining<=0) {setNow(Date.now()); return;}
    const timer=window.setTimeout(()=>setNow(Date.now()),remaining);
    return ()=>window.clearTimeout(timer);
  }, [expiresAt]);

  useEffect(() => {
    if (!open || !accountMatches) return;
    setNow(Date.now());
    setPending(!demo && pendingStops(ownerId, reportId).length > 0);
    if (!demo) setRemoval(readRemovalHandle(ownerId,reportId));
    void load();
    const refresh = () => {if (!session.current && document.visibilityState!=='hidden' && (demo || navigator.onLine)) void load();};
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const poll = window.setInterval(refresh, 15_000);
    window.addEventListener('online', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(poll);
      window.removeEventListener('online', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [open, accountMatches, demo, load, ownerId, reportId]);

  function stop(intent: StopIntent, notice: string) {
    const current = session.current;
    if (current) release(current);
    session.current = null;
    ++generation.current;
    setLocal(null);
    setRemoval(null);
    setState(null);
    setPending(true);
    setMessage(notice);
    void revoke(intent).then(() => {
      if (!mounted.current) return;
      const remaining = !demo && pendingStops(ownerId, reportId).length > 0;
      setPending(remaining);
      if (!remaining) void load();
    });
  }

  function start(mode: ShareMode) {
    if (!matches.current || !state || visibleMarker(state.marker, Date.now()) || session.current || pending || (!demo && (!navigator.onLine || document.visibilityState==='hidden'))) return;
    if (!demo && !navigator.geolocation) {setMessage('Your browser cannot provide a location.'); return;}
    const s: Session = {id: crypto.randomUUID(), base: state.version, mode, start: Date.now(),
      sending: false, acknowledged: false, lastAttempt: 0, lastUpload:0, watchGeneration:0, deliveryEpoch:0, controller:new AbortController()};
    ++generation.current;
    session.current = s;
    setLocal(s);
    setNow(s.start);
    setMessage(demo ? 'Preparing a fictional location…' : 'Waiting for a fresh device location…');

    function valid() {
      if (session.current !== s || !matches.current) return false;
      if (Date.now() >= s.start + liveDuration) {
        stop(s, mode === 'live' ? 'The 15-minute sharing period ended.' : 'The location request timed out.');
        return false;
      }
      return true;
    }
    async function send(fix: Fix) {
      if (!valid() || s.sending || (!demo && (!navigator.onLine || document.visibilityState==='hidden')) || fix.timestamp < s.start - 1000) return;
      if (mode==='live' && s.lastUpload>0 && Date.now()-s.lastUpload<5_000) return;
      if (mode === 'once') {
        // Network retries use only the exact point the user consented to send.
        s.oneTimeFix ??= fix;
        fix = s.oneTimeFix;
        clearWatch(s);
        if (Date.now() - fix.timestamp > 55_000) {stop(s, 'The one-time point expired before delivery was confirmed.'); return;}
      }
      s.sending = true;
      s.lastUpload = Date.now();
      s.lastAttempt = Date.now();
      const deliveryEpoch=s.deliveryEpoch;
      try {
        const result = await writeFix(reportId, demo, s, fix, s.acknowledged, s.controller.signal);
        if (!valid()) return;
        if (result.marker?.sessionId !== s.id) throw Error('SHARE_ENDED');
        s.acknowledged = true;
        if (!demo) setRemoval(saveRemovalHandle(ownerId,reportId,result));
        if (mode === 'once') {
          release(s);
          session.current = null;
          setLocal(null);
        }
        if (deliveryEpoch!==s.deliveryEpoch || !demo && (!navigator.onLine || document.visibilityState==='hidden')) return;
        setState(result);
        setNow(Date.now());
        setMessage('');
      } catch (error) {
        if (!valid()) return;
        if (error instanceof Error && /SHARE_CHANGED|SHARE_ENDED|FORBIDDEN/.test(error.message)) {
          stop(s, 'Sharing changed. Check this receipt before sharing again.');
        } else {
          setMessage(mode === 'once' ? 'Delivery unconfirmed. Retrying the same point.' : 'Delivery unconfirmed. Retrying with a fresh location while consent is active.');
        }
      } finally {s.sending = false;}
    }
    function watch() {
      if (!valid() || s.sending || (!demo && (!navigator.onLine || document.visibilityState==='hidden'))) return;
      s.lastAttempt = Date.now();
      if (s.oneTimeFix) {void send(s.oneTimeFix); return;}
      if (demo) {
        void send({latitude:22.5903, longitude:88.3704, accuracy:25, timestamp:Date.now()});
        return;
      }
      clearWatch(s);
      const watchGeneration=s.watchGeneration;
      s.watch = navigator.geolocation.watchPosition(
        position => {if (s.watchGeneration!==watchGeneration) return; const {latitude,longitude,accuracy} = position.coords;
          void send({latitude, longitude, accuracy, timestamp: position.timestamp});},
        error => {
          if (!valid() || s.watchGeneration!==watchGeneration) return;
          if (error.code === 1) stop(s, 'Location permission is off. Allow location in your browser to share.');
          else setMessage('Waiting for a device location. You can stop this request at any time.');
        }, {enableHighAccuracy:true, maximumAge:0, timeout:12_000});
    }
    s.timer = window.setInterval(() => {
      if (!valid()) return;
      if (!demo && (!navigator.onLine || document.visibilityState==='hidden')) {clearWatch(s); return;}
      // A stationary device may emit no further events. Request a fresh sample after reconnect or timeout.
      if (Date.now() - s.lastAttempt >= 15_000 || (!demo && s.watch === undefined && !s.oneTimeFix)) watch();
    }, 1000);
    watch();
  }

  const marker = visibleMarker(state?.marker ?? null, now);
  const knownRemoval = removal && (!removal.expiresAt || Date.parse(removal.expiresAt)>now) ? removal : null;
  const active = local ?? (marker?.sessionId && state ? {id:marker.sessionId, base:state.version-1} : knownRemoval);
  const end = marker?.expiresAt ? Date.parse(marker.expiresAt) : local?.mode === 'live' ? local.start + liveDuration : null;
  return <div className="report-location">
    <button type="button" className="location-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <MapPin size={15} aria-hidden="true"/>Private reporter location{!open && marker && (marker.mode === 'live' ? ' · Live location shared' : ' · One-time location shared')}
    </button>
    {open && <div className="location-controls">
      <p>Share this device’s position with the operators and administrators reviewing this report. They can open the point in Google Maps. The incident landmark is recorded separately.</p>
      {demo && <small>Demo uses a fictional point in Kolkata.</small>}
      <div className="location-connection">{online ? 'Online' : demo ? 'Offline · Synthetic demo' : 'Offline · Location uploads paused'}</div>
      {!accountMatches ? <p role="status">Sign in with this report's account to share its location.</p> : pending ? <p role="status">Collection stopped. Waiting for the server to confirm removal.</p> : <>
        {marker && <div className="location-status"><strong>{marker.mode === 'live' ? 'Live location shared' : 'One-time location shared'}</strong>
          <small>Last received {ageOf(marker.receivedAt,now)} · Fix {ageOf(marker.capturedAt,now)} · Accuracy ±{Math.ceil(marker.accuracy)} m</small></div>}
        {end && <p>Time remaining <strong>{countdown(end,now)}</strong></p>}
        {message && <p role="status">{message}</p>}
        {active ? <>{!marker && !local && <p>Showing removal controls for your last confirmed share.</p>}
          <button type="button" className="location-action" onClick={() => stop(active, 'Location sharing stopped.')}>
          {(marker?.mode ?? knownRemoval?.mode) === 'once' ? 'Remove shared location' : 'Stop sharing'}
        </button></> : readError ? <p role="alert">Location status unavailable. <button type="button" onClick={() => void load()}>Retry</button></p> :
        state ? <><small>A one-time point stays available until you remove it. Live sharing ends after 15 minutes or when you leave this page.</small>
          <div className="location-actions">
            <button type="button" disabled={!online && !demo} onClick={() => start('once')}>Share my location once</button>
            <button type="button" disabled={!online && !demo} onClick={() => start('live')}>Share live for 15 minutes</button>
          </div></> : <p role="status">Checking sharing status…</p>}
      </>}
    </div>}
  </div>;
}
