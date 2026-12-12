'use client';

import {useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {ChevronDown, Map as MapIcon, Navigation, Radio, ShieldCheck} from 'lucide-react';
import {useRescueGps} from '../hooks/use-rescue-gps';
import {formatTime} from '../lib/dates';
import {createClient} from '../lib/supabase/browser';
import {AuthenticationRequiredError} from '../lib/supabase/auth-failure';
import {useAccountAccess} from './account-access';
import type {RescuePoint, RescueStatus, RescueTrackingState} from '../types/rescue-tracking';
import {ageOf, pendingStops, readLocation, reportLocationAcknowledged, visibleMarker} from './report-location-data';
import {ResponderLocationEditor, ResponderLocationView} from './responder-location';
import {assignRescue, listRescueTasks, readRescueTracking, rescueErrorMessage, revokeRescue, setRescueStatus, setVictimAccess} from './rescue-tracking-data';
import {Button} from './ui/button';
import {Input} from './ui/input';
import type RescueTrackingMap from './rescue-tracking-map';
import './rescue-tracking.css';

const statusLabels = {on_the_way: 'On the way', arrived: 'Arrived'};
type Mode = 'owner' | 'staff' | 'responder';
interface AccountProps {ownerId: string; demo: boolean}
interface ReportProps extends AccountProps {reportId: string}
interface PanelProps extends ReportProps {mode: Mode}
interface Ack {id: string; version: number; expires: number | null}
type ReadResult<T> = {status: 'ready'; value: T} | {status: 'loading' | 'offline' | 'hidden' | 'failed'; value: null};

// A changed account must unmount the map, inputs and GPS controller, even if it switches back.
function AccountGate({ownerId, demo, children}: AccountProps & {children: ReactNode}) {
  const [session, setSession] = useState({matches: false, checked: false, epoch: 0});
  useEffect(() => {
    if (demo) return;
    let blocked = false;
    const {data: {subscription}} = createClient().auth.onAuthStateChange((_event, next) => {
      if (blocked) return;
      const matches = next?.user.id === ownerId;
      setSession(old => ({matches, checked: true, epoch: old.epoch + Number(!matches)}));
    });
    const stop=()=>{
      blocked = true;
      setSession(old=>({matches:false,checked:true,epoch:old.epoch+1}));
    };
    window.addEventListener('sahay-before-signout',stop);
    return () => {
      subscription.unsubscribe();
      window.removeEventListener('sahay-before-signout', stop);
    };
  }, [ownerId, demo]);
  if (!demo && !session.matches) return <p role="status">{session.checked ? 'Sign in with the account for this report.' : 'Checking your account…'}</p>;
  return <div key={session.epoch}>{children}</div>;
}

function useForegroundRead<T>(read: () => Promise<T>,reportId?:string) {
  const access=useAccountAccess();
  const [result, setResult] = useState<ReadResult<T>>({status: 'loading', value: null});
  const mounted = useRef(false);
  const pageHidden = useRef(false);
  const sequence = useRef(0);
  const pending = useRef(false),rerun=useRef(false);
  const [invalidated,setInvalidated]=useState(false);
  const refresh = useCallback(async function refreshRead(force = true) {
    if (!mounted.current) return;
    if (access?.signal.aborted || !navigator.onLine || document.hidden || pageHidden.current) {
      sequence.current++;
      pending.current = false;rerun.current=false;setInvalidated(false);
      setResult({status: access?.signal.aborted?'failed':navigator.onLine ? 'hidden' : 'offline', value: null});
      return;
    }
    if (!force && pending.current) return;
    rerun.current=false;
    const generation = ++sequence.current;
    pending.current = true;
    try {
      const value = await read();
      if (mounted.current && generation === sequence.current && !rerun.current && !access?.signal.aborted && !document.hidden && !pageHidden.current && navigator.onLine) {setResult({status:'ready',value});setInvalidated(false);}
    } catch(error) {
      if (mounted.current && generation === sequence.current) {
        if(error instanceof AuthenticationRequiredError && !access?.signal.aborted)access?.reject();
        if(!rerun.current){setResult({status:'failed',value:null});setInvalidated(false);}
      }
    } finally {
      if (generation === sequence.current) {pending.current=false;if(rerun.current){rerun.current=false;if(mounted.current&&!access?.signal.aborted&&!document.hidden&&!pageHidden.current&&navigator.onLine)void refreshRead(false);}}
    }
  }, [read,access]);
  useEffect(() => {
    mounted.current = true;
    pageHidden.current = false;rerun.current=false;pending.current=false;
    const resume = () => {void refresh();};
    const pageShow = () => {pageHidden.current = false; resume();};
    const suspend = () => {
      pageHidden.current = true;
      sequence.current++;
      pending.current = false;rerun.current=false;setInvalidated(false);
      setResult({status: 'hidden', value: null});
    };
    const acknowledged=(event:Event)=>{if(!reportId||(event as CustomEvent<{reportId?:unknown}>).detail?.reportId!==reportId||!mounted.current||access?.signal.aborted||!navigator.onLine||document.hidden||pageHidden.current)return;setInvalidated(true);if(pending.current)rerun.current=true;else void refresh(false);};
    resume();
    const timer = window.setInterval(() => {
      if (!access?.signal.aborted && !pageHidden.current && !document.hidden && navigator.onLine) void refresh(false);
    }, 5000);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    window.addEventListener('offline', resume);
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', pageShow);
    window.addEventListener(reportLocationAcknowledged,acknowledged);
    access?.signal.addEventListener('abort',resume,{once:true});
    return () => {
      mounted.current = false;
      sequence.current++;pending.current=false;rerun.current=false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('offline', resume);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', pageShow);
      window.removeEventListener(reportLocationAcknowledged,acknowledged);
      access?.signal.removeEventListener('abort',resume);
    };
  }, [refresh,reportId,access]);
  return {result, refresh,invalidated};
}

async function readAck({reportId, ownerId, demo}: ReportProps): Promise<Ack | null> {
  const {marker, version} = await readLocation(reportId, demo);
  const point = visibleMarker(marker, Date.now());
  if (!point?.sessionId || (!demo && pendingStops(ownerId, reportId).some(stop => stop.id === point.sessionId))) return null;
  return {id: point.sessionId, version, expires: point.expiresAt ? Date.parse(point.expiresAt) : null};
}

function Freshness({point, now, showExpiry = false}: {point: RescuePoint | null; now: number; showExpiry?: boolean}) {
  if (!point) return <span className="rescue-muted">Location unavailable</span>;
  const current = Math.max(now - Date.parse(point.capturedAt), now - Date.parse(point.receivedAt)) <= 20000;
  return <div className="rescue-fix">
    <span className={'rescue-freshness ' + (current ? 'is-current' : 'is-delayed')}>{current ? 'Current' : 'Delayed'}</span>
    <span>Captured {ageOf(point.capturedAt, now)} · Accuracy ±{Math.round(point.accuracy)} m</span>
    {showExpiry && <small>Sharing expires at <time dateTime={point.expiresAt}>{formatTime(point.expiresAt)}</time></small>}
  </div>;
}

function freshPoint(point: RescuePoint | null, now: number) {
  return point && Date.parse(point.expiresAt) > now && now - Date.parse(point.capturedAt) <= 60000
    && now - Date.parse(point.receivedAt) <= 60000 ? point : null;
}

function ReadNotice({status}: {status: ReadResult<unknown>['status']}) {
  const labels = {loading: 'Checking private tracking…', offline: 'Offline. Reconnect to see current tracking.',
    hidden: 'Tracking pauses while this page is hidden.', failed: 'Tracking unavailable. Checking again shortly.', ready: ''};
  return <p role="status">{labels[status]}</p>;
}

type Save = (work: () => Promise<unknown>, message: string) => Promise<void>;

function AssignmentForm({state, reportId, demo, save, busy}: ReportProps & {state: RescueTrackingState; save: Save; busy: boolean}) {
  const [email, setEmail] = useState('');
  const [team, setTeam] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!confirmed || !email.trim() || !team.trim() || busy) return;
    void save(() => assignRescue(reportId, demo, state.assignmentRevision, email.trim(), team.trim(), confirmed), 'Rescue assignment saved.');
  };
  return <form className="rescue-form" onSubmit={submit}>
    <h4>{state.assignment ? 'Change assigned team' : 'Assign a responding team'}</h4>
    <label>Responder email<Input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="off"/></label>
    <label>Assigned rescue team<Input value={team} onChange={e => setTeam(e.target.value)} required maxLength={80}/></label>
    <label className="rescue-confirm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>I verified this responder and team</label>
    <div className="rescue-actions">
      <Button type="submit" disabled={busy || !confirmed || !team.trim() || !email.trim()}>Assign team</Button>
      {state.assignment && <Button type="button" variant="outline" disabled={busy}
        onClick={() => void save(() => revokeRescue(reportId, demo, state.assignmentRevision), 'Assignment removed. Team access has ended.')}>Remove assignment</Button>}
    </div>
  </form>;
}

function StatusForm({state, reportId, demo, save, busy}: ReportProps & {state: RescueTrackingState; save: Save; busy: boolean}) {
  const [status, setStatus] = useState<RescueStatus>(state.assignment!.status);
  return <form className="rescue-status-form" onSubmit={e => {
    e.preventDefault();
    void save(() => setRescueStatus(reportId, demo, state.assignmentRevision, state.controlVersion, status), 'Rescue status updated.');
  }}>
    <label>Rescue status<select className="select-input" value={status} onChange={e => setStatus(e.target.value as RescueStatus)}>
      <option value="on_the_way">On the way</option><option value="arrived">Arrived</option>
    </select></label>
    <Button type="submit" variant="outline" disabled={busy || state.assignment!.status === status}>Save status</Button>
  </form>;
}

function AudienceControls({state, ack, now, busy, save, ...props}: ReportProps & {
  state: RescueTrackingState; ack: Ack | null; now: number; busy: boolean; save: Save;
}) {
  const team = state.assignment!.teamName;
  const current = useRef(false);
  useEffect(() => {
    current.current = true;
    return () => {current.current = false;};
  }, []);
  const {reportId, demo} = props;
  const allowed = state.victimAccess.allowed && Date.parse(state.victimAccess.expiresAt ?? '') > now;
  const available = ack && (ack.expires === null || ack.expires > now) && ack.id === state.victimPoint?.sessionId;
  return <section className="rescue-section">
    <h4><ShieldCheck aria-hidden="true"/>Who can see your location</h4>
    {allowed ? <>
      <p>{team} can see your shared location until {formatTime(state.victimAccess.expiresAt!)}.</p>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void save(
        () => setVictimAccess(reportId, demo, state.assignmentRevision, false),
        'Team access ended. Share a new location before allowing access again.',
      )}>Remove team access</Button>
    </> : <>
      <p>{!available ? 'Share your location with the control room first. You can then give the assigned team access for up to 15 minutes.'
        : state.victimAccess.canAllow ? 'Your shared location is visible to you and the control room. Team access lasts up to 15 minutes.'
        : 'Stop your current location share and start a new one to allow the team access again.'}</p>
      {available && state.victimAccess.canAllow && <Button type="button" variant="outline" disabled={busy} onClick={() => void save(async () => {
        const latest = await readAck(props);
        if (!current.current || document.hidden || !navigator.onLine || latest?.id !== ack.id || latest.version !== ack.version)
          throw new SessionChanged();
        return setVictimAccess(reportId, demo, state.assignmentRevision, true, ack.version, ack.id);
      }, 'Team access updated.')}>Allow {team} to see my location</Button>}
    </>}
  </section>;
}

class SessionChanged extends Error {}

function LiveMap({state, team, victim}: {state: RescueTrackingState; team: RescuePoint | null; victim: RescuePoint | null}) {
  const [TrackingMap, setMap] = useState<typeof RescueTrackingMap | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const destination = victim ? null : state.destination;
  async function load() {
    setLoading(true);
    setFailed(false);
    try {
      const module = await import('./rescue-tracking-map');
      setMap(() => module.default);
    } catch {setFailed(true);}
    finally {setLoading(false);}
  }
  if (!team && !victim && !destination) return null;
  return <section className="rescue-map-section">
    <h4><MapIcon aria-hidden="true"/>Private tracking map</h4>
    {TrackingMap ? <>
      <TrackingMap key={[team?.startedAt, victim?.startedAt, !!destination].join('|')}
        team={team} victim={victim} destination={destination} teamName={state.assignment!.teamName}/>
      <button type="button" className="rescue-link" onClick={() => setMap(null)}>Close map</button>
    </> : <>
      <p>OpenStreetMap receives the viewed map area when you load this map.</p>
      {failed && <p role="status">The map could not load. Check your connection and try again.</p>}
      <Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>
        {loading ? 'Loading map…' : 'Load private map'}
      </Button>
    </>}
  </section>;
}

function TrackingBody(props: PanelProps & {editor?: boolean; taskListUnavailable?: boolean}) {
  const {reportId, ownerId, mode, demo, editor} = props;
  const load = useCallback(async () => {
    const state = await readRescueTracking(reportId, demo);
    const ack = mode === 'owner' && state.active && state.assignment && state.permissions.canGrant ?
      await readAck({reportId, ownerId, demo}) : null;
    if (mode === 'owner' && state.permissions.canGrant && state.victimPoint?.sessionId !== ack?.id) {
      return {state: {...state, victimPoint: null}, ack: null};
    }
    return {state, ack};
  }, [reportId, ownerId, mode, demo]);
  const {result, refresh,invalidated} = useForegroundRead(load,reportId);
  const state = props.taskListUnavailable ? null : result.value?.state ?? null;
  const [notice, setNotice] = useState('');
  const [stoppedSession, setStoppedSession] = useState<string | null>(null);
  const [pendingStop, setPendingStop] = useState(false);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const live = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    live.current = true;
    return () => {live.current = false;};
  }, []);
  useEffect(() => {
    if (!state) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    // Expiry can fall between second ticks. Remove the marker at that instant.
    const deadlines = [Date.parse(state.victimAccess.expiresAt ?? '')];
    for (const point of [state.teamPoint, state.victimPoint]) {
      if (!point) continue;
      const oldest = Math.min(Date.parse(point.capturedAt), Date.parse(point.receivedAt));
      deadlines.push(Date.parse(point.expiresAt), oldest + 20001, oldest + 60001);
    }
    const timeouts = deadlines.filter(end => end > Date.now()).map(end => window.setTimeout(() => setNow(Date.now()), end - Date.now()));
    return () => {window.clearInterval(timer); timeouts.forEach(id => window.clearTimeout(id));};
  }, [state]);
  const save: Save = async (work, success) => {
    if (writing.current || !navigator.onLine || document.hidden) return;
    writing.current = true;
    setBusy(true);
    setNotice('');
    try {
      await work();
      if (live.current) setNotice(success);
    } catch (error) {
      if (live.current) setNotice(error instanceof SessionChanged ? 'Your shared location changed. Review the current session before allowing team access.' : rescueErrorMessage(error));
    } finally {
      await refresh();
      writing.current = false;
      if (live.current) setBusy(false);
    }
  };
  return <div className="rescue-tracking">
    {demo && <p className="rescue-synthetic">Synthetic demo · Fictional locations</p>}
    {mode === 'responder' && <RescueGpsControls {...props} state={state} refresh={refresh}
      onStop={setStoppedSession} onPending={setPendingStop}/>}
    {!state ? <ReadNotice status={props.taskListUnavailable && result.status === 'ready' ? 'failed' : result.status}/> : !state.active ? <p>This report is closed. Tracking has ended.</p> : <>
      {state.assignment ? <>
        <div className="rescue-heading"><span className="rescue-symbol"><Navigation aria-hidden="true"/></span>
          <div><small>Assigned rescue team</small><h3 dir="auto">{state.assignment.teamName}</h3></div>
          <span className="rescue-status">{statusLabels[state.assignment.status]}</span>
        </div>
        <TrackingLocations key={state.assignmentRevision} state={state} now={Math.max(now, Date.now())} mode={mode} hideVictim={invalidated}
          hideTeam={mode === 'responder' && (pendingStop || Boolean(stoppedSession && state.teamPoint?.sessionId === stoppedSession))}/>
        {(mode === 'staff' && state.permissions.canAssign || mode === 'responder' && state.permissions.canPublish) &&
          <StatusForm key={'status:'+state.assignmentRevision + ':' + state.controlVersion} {...props} {...{state, save, busy}}/>}
        {mode === 'owner' && state.permissions.canGrant && (invalidated?<p role="status">Checking the latest shared point…</p>:
          <AudienceControls key={'audience:'+state.assignmentRevision} {...props} {...{state, now, save, busy}} ack={result.value?.ack ?? null}/>)}
      </> : <>
        <p>No rescue team is assigned to this report.</p>
        {mode === 'owner' && <ResponderLocationView {...{reportId, demo}} active/>}
        {editor && state.permissions.canAssign && <ResponderLocationEditor {...{reportId, demo}} expectedOwnerId={ownerId} active/>}
      </>}
      {editor && state.permissions.canAssign && <AssignmentForm key={state.assignmentRevision} {...props} {...{state, save, busy}}/>}
    </>}
    {notice && <p className="rescue-notice" role="status">{notice}</p>}
  </div>;
}

function TrackingLocations({state, now, mode, hideTeam,hideVictim=false}: {state: RescueTrackingState; now: number; mode: Mode; hideTeam: boolean;hideVictim?:boolean}) {
  const team = hideTeam ? null : freshPoint(state.teamPoint, now);
  const allowed = mode !== 'responder' || state.victimAccess.allowed && Date.parse(state.victimAccess.expiresAt ?? '') > now;
  const victim = allowed && !hideVictim ? freshPoint(state.victimPoint, now) : null;
  return <>
    <div className="rescue-locations">
      <section className="rescue-location-row"><h4>Team GPS</h4><Freshness point={team} now={now} showExpiry/></section>
      {(mode !== 'responder' || allowed) && <section className="rescue-location-row"><h4>{mode === 'owner' ? 'Your GPS' : 'Report owner GPS'}</h4><Freshness point={victim} now={now}/></section>}
      {!victim && state.destination && <section className="rescue-location-row"><h4>Verified incident destination</h4><span dir="auto">{state.destination.label}</span></section>}
    </div>
    <LiveMap state={state} team={team} victim={victim}/>
  </>;
}

function RescueGpsControls({reportId, ownerId, demo, state, refresh, onStop, onPending}: ReportProps & {
  state: RescueTrackingState | null; refresh: (force?:boolean) => Promise<void>; onStop: (id: string | null) => void; onPending: (pending: boolean) => void;
}) {
  const onState = useCallback(() => {void refresh(false);}, [refresh]);
  const gps = useRescueGps({reportId, ownerId, demo, state, onState});
  useLayoutEffect(() => onPending(Boolean(gps.pendingStop)), [onPending, gps.pendingStop]);
  const hasSession = Boolean(gps.consent || (state?.teamPoint?.sessionId && Date.parse(state.teamPoint.expiresAt) > Date.now()));
  if (!state?.permissions.canPublish && !hasSession && !gps.pendingStop && !gps.message) return null;
  return <section className="rescue-section rescue-gps-controls">
    <h4><Radio aria-hidden="true"/>Share my GPS</h4>
    <p>Keep this page open on your phone. Sharing lasts 15 minutes and pauses when the page is hidden or offline.</p>
    {hasSession ? <Button type="button" variant="outline" disabled={gps.pendingStop} onClick={() => {
      onStop(gps.consent?.id ?? state?.teamPoint?.sessionId ?? null);
      void gps.stop();
    }}>Stop sharing my location</Button>
      : <Button type="button" disabled={!state?.active || !state.permissions.canPublish || gps.pendingStop}
        onClick={() => void gps.start()}>Start sharing my location</Button>}
    {gps.message && <p role="status">{gps.message}</p>}
  </section>;
}

export function RescueTrackingPanel(props: PanelProps) {
  return <AccountGate key={[props.reportId, props.ownerId, props.demo, props.mode].join(':')} {...props}><TrackingBody {...props}/></AccountGate>;
}

export function RescueAssignmentEditor(props: ReportProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className="rescue-editor">
    <button type="button" className="rescue-toggle" aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}>
      Manage rescue assignment<ChevronDown aria-hidden="true"/>
    </button>
    <div id={id}>{open && <AccountGate key={[props.reportId, props.ownerId, props.demo].join(':')} {...props}>
      <TrackingBody {...props} mode="staff" editor/>
    </AccountGate>}</div>
  </div>;
}

function TaskList({ownerId, demo}: AccountProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const load = useCallback(() => listRescueTasks(demo), [demo]);
  const {result} = useForegroundRead(load);
  const selectedActive = selected && (!result.value || result.value.some(task => task.reportId === selected));
  useEffect(() => {if (selected && result.value && !selectedActive) setSelected(null);}, [result.value, selected, selectedActive]);
  return <div className="rescue-tasks">
    {!result.value ? <ReadNotice status={result.status}/> : !result.value.length ? <p>No active rescue assignments.</p> :
      <div className="rescue-task-list">{result.value.map(task =>
        <button type="button" key={task.reportId} className="rescue-task" aria-expanded={selected === task.reportId}
          onClick={() => setSelected(selected === task.reportId ? null : task.reportId)}>
          <span><strong dir="auto">{task.title}</strong><small>{task.teamName} · {statusLabels[task.status]}</small></span>
          <ChevronDown aria-hidden="true"/>
        </button>)}</div>}
    {selected && selectedActive && <TrackingBody key={selected} reportId={selected} {...{ownerId, demo}} mode="responder" taskListUnavailable={!result.value}/>}
  </div>;
}

export function RescueTasks(props: AccountProps) {
  return <section className="rescue-tasks-page">
    <header><h1>My rescue assignments</h1><p>Open an assignment to update your status or share your phone’s location for 15 minutes.</p></header>
    <TaskList {...props}/>
  </section>;
}
