'use client';

import {createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import {useRouter} from 'next/navigation';
import {createClient} from '../lib/supabase/browser';
import {errorMessage} from '../hooks/api';
import {maskPii} from '../lib/security/pii';
import {claimOfflineDraft, pendingFile,pendingFor, saveOffline, type OfflineInput, type PendingReport} from '../domains/reporting/offline-store';
import {syncOffline} from '../domains/reporting/offline-sync';
import {clearHotspotReceipts,FallbackActions} from '../domains/delivery/fallback-actions';
import type {DeliveryPass} from '../domains/delivery/packet';

const Outbox = createContext<{
  save: (id:string, input:OfflineInput) => Promise<void>;
  reports: PendingReport[] | null;
  online: boolean;
  syncing: boolean;
  error: string;
  accepted: string;
  retry: () => void;
  claim: (code:string) => Promise<void>;
  accountLabel: string;
  pass: DeliveryPass|null;
} | null>(null);
export const useCitizenOutbox = () => useContext(Outbox);

export function CitizenOutbox({owner, children,pass=null}: {owner:string; children:ReactNode; pass?:DeliveryPass|null}) {
  const router = useRouter();
  const [account,setAccount] = useState<string | null>(null);
  const [accountLabel,setAccountLabel] = useState('');
  const [reports,setReports] = useState<PendingReport[] | null>(null);
  const [online,setOnline] = useState(true);
  const [syncing,setSyncing] = useState(false);
  const [error,setError] = useState('');
  const [accepted,setAccepted] = useState('');
  const refresh = useRef<() => void>(() => {});
  const retry = useRef<() => void>(() => {});
  const active = useRef<AbortController | null>(null);
  const broadcast = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const {data:{subscription}} = createClient().auth.onAuthStateChange((_event,session) => {
      const current = session?.user.id ?? '';
      if (current !== owner) active.current?.abort();
      setOnline(navigator.onLine);
      setAccount(current);
      setAccountLabel(session?.user.email ?? current.slice(0,8));
    });
    return () => subscription.unsubscribe();
  },[owner]);
  useEffect(() => {
    if (account !== null && account !== owner) router.refresh();
  },[owner,account,router]);

  useEffect(() => {
    if (account !== owner) return;
    const controller = new AbortController();
    const {signal} = controller;
    active.current = controller;
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('sahay-outbox:'+owner);
    broadcast.current = channel;
    let reading = 0, running = false, again = false;
    const load = () => {
      const version = ++reading;
      void pendingFor(owner).then(rows => {
        if (!signal.aborted && version === reading) {
          setReports(rows.sort((a,b) => a.savedAt-b.savedAt));
          clearHotspotReceipts(owner,rows);
        }
      }).catch(cause => {if (!signal.aborted) setError('Device storage could not be read. '+errorMessage(cause));});
    };
    const received = (id:string) => {setAccepted(id); router.refresh();};
    const run = async () => {
      if (signal.aborted || !navigator.onLine) return;
      if (running) {again = true; return;}
      running = true;
      try {
        do {
          again = false;
          if ((await pendingFor(owner)).length === 0 || signal.aborted) break;
          setSyncing(true);
          setError('');
          await syncOffline(owner,signal,id => {
            if (signal.aborted) return;
            load();
            channel?.postMessage({accepted:id});
            if (id) received(id);
          });
        } while (again && !signal.aborted);
      } catch (cause) {
        if (!signal.aborted) setError(errorMessage(cause));
      } finally {
        running = false;
        if (!signal.aborted) {setSyncing(false); load();}
      }
    };
    if (channel) channel.onmessage = event => {
      if (signal.aborted) return;
      load();
      if (event.data?.accepted) received(event.data.accepted);
    };
    const connectivity = () => {setOnline(navigator.onLine); if (navigator.onLine) void run();};
    const visible = () => {if (document.visibilityState === 'visible') {load(); connectivity();}};
    refresh.current = load;
    retry.current = () => {void run();};
    load();
    connectivity();
    window.addEventListener('online',connectivity);
    window.addEventListener('offline',connectivity);
    document.addEventListener('visibilitychange',visible);
    const timer = window.setInterval(visible,60_000);
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/citizen/offline-worker',{scope:'/citizen', updateViaCache:'none'}).catch(() => {});
    }
    return () => {
      controller.abort();
      channel?.close();
      clearInterval(timer);
      window.removeEventListener('online',connectivity);
      window.removeEventListener('offline',connectivity);
      document.removeEventListener('visibilitychange',visible);
    };
  },[owner,account,router]);

  const save = useCallback(async (id:string,input:OfflineInput) => {
    const signal = active.current?.signal;
    if (!signal || signal.aborted) throw new Error('Sign in with your account to save a report.');
    await saveOffline(owner,id,input);
    if (signal.aborted) return;
    refresh.current();
    broadcast.current?.postMessage({});
    retry.current();
  },[owner]);
  const claim = useCallback(async (code:string) => {
    const signal = active.current?.signal;
    if (!signal || signal.aborted || !navigator.onLine) throw new Error('Reconnect and sign in to send a recovered report.');
    const {data} = await createClient().auth.getSession();
    if (signal.aborted || data.session?.user.id !== owner) throw new Error('Your account changed. Reopen the dashboard before sending.');
    await claimOfflineDraft(owner,code);
    if (!signal.aborted) {refresh.current(); broadcast.current?.postMessage({}); retry.current();}
  },[owner]);
  if (account !== owner) return <p role="status" className="citizen-main">{account === null ? 'Opening your reports…' : 'Your account changed. Reopen your citizen dashboard after signing in.'}</p>;
  return <Outbox.Provider value={{save,claim,accountLabel,reports,online,syncing,error,accepted,pass,retry:() => retry.current()}}>{children}</Outbox.Provider>;
}

function RecoverOfflineReport({claim, accountLabel}:{claim:(code:string)=>Promise<void>; accountLabel:string}) {
  const [code,setCode] = useState(''), [busy,setBusy] = useState(false), [message,setMessage] = useState('');
  return <details><summary>Recover a report saved offline</summary>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true); setMessage('');
      try {await claim(code); setCode(''); setMessage('Added to this account’s delivery queue.');}
      catch (error) {setMessage(errorMessage(error));}
      finally {setBusy(false);}
    }}>
      <label className="field-label">Recovery code<input className="select-input" autoComplete="off" spellCheck={false}
        required maxLength={24} value={code} onChange={event=>setCode(event.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX"/></label>
      <p>Send the saved report using the signed-in account {accountLabel}.</p>
      <button type="submit" disabled={busy || !code.trim()}>{busy ? 'Recovering…' : 'Send with this account'}</button>
      {message && <p role="status">{message}</p>}
    </form></details>;
}

export function CitizenDelivery() {
  const box = useCitizenOutbox();
  if (!box) return null;
  const reports = box.reports ?? [];
  const status = box.reports === null ? (box.error ? 'Saved report count unavailable' : 'Reading saved reports…') :
    box.syncing ? 'Syncing saved reports…' : reports.length ? 'Saved reports on this device: '+reports.length : 'No reports waiting to sync';
  return <section className="citizen-delivery" aria-label="Report delivery">
    <p role="status"><strong>{box.online ? 'Online' : 'Offline'}</strong> · {status}</p>
    {reports.length > 0 && <>
      <ul>{reports.map(report => <li key={report.id}>
        <strong>{report.reportId ? 'Server received report '+report.reportId.slice(0,8).toUpperCase() : 'Awaiting server receipt'}</strong>
        <span> · {report.reportId ? 'Received by control room' : 'Saved on this device'}</span>
        {' · '}{maskPii(report.source.text) || 'Media report'}
        {report.remaining.length > 0 && <span> · {report.remaining.length} {report.remaining.length === 1 ? 'attachment' : 'attachments'} waiting to upload</span>}
        {report.error && <p role="alert">Sync paused. {report.error}</p>}
        {report.errorStatus===409&&<ConflictedDraftRecovery report={report}/>}
        <FallbackActions report={report} pass={box.pass}/>
      </li>)}</ul>
      {box.online ? <button type="button" disabled={box.syncing} onClick={box.retry}>Retry delivery</button> :
        <p>Keep this browser’s site data. Delivery resumes when you reconnect and open your citizen dashboard with the same account.</p>}
    </>}
    {box.accepted && <p role="status">Server received report {box.accepted.slice(0,8).toUpperCase()} · Received by control room. Assessment and human review have separate statuses.</p>}
    {box.error && <p role="alert">{box.error}</p>}
    {box.online && <RecoverOfflineReport claim={box.claim} accountLabel={box.accountLabel}/>}
  </section>;
}

function ConflictedDraftRecovery({report}:{report:PendingReport}) {
  const [copies,setCopies]=useState<Array<{key:string;name:string;url:string}>>([]),[error,setError]=useState('');
  const generation=useRef(0),urls=useRef(new Set<string>());
  useEffect(()=>()=>{generation.current++;for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();},[report.owner,report.id]);
  async function prepare(){
    const version=++generation.current;setError('');
    try {
      const next=[];
      for(const key of report.remaining){
        const file=await pendingFile(report,key);
        if(version!==generation.current)return;
        if(!file)throw new Error('A saved attachment is unavailable. Keep the browser data and contact the control room.');
        const url=URL.createObjectURL(file);urls.current.add(url);next.push({key,name:file.name,url});
      }
      if(version===generation.current)setCopies(next);
    }catch(cause){if(version===generation.current)setError(errorMessage(cause));}
  }
  return <details><summary>Recover this preserved draft</summary>
    <p>This draft has not received a matching acknowledgement. Check My reports for an existing receipt before sending anything again. A changed source needs a new report; SAHAY will not change its key automatically.</p>
    <label>Original saved source<textarea readOnly value={report.source.text}/></label>
    {report.source.reportedLocation!==null&&<label>Original saved place<textarea readOnly value={report.source.reportedLocation}/></label>}
    {!!report.remaining.length&&<><button type="button" onClick={()=>void prepare()}>Prepare saved attachment copies</button>
      <ul>{copies.map(file=><li key={file.key}><a href={file.url} download={file.name}>Save {file.name}</a></li>)}</ul></>}
    {error&&<p role="alert">{error}</p>}
  </details>;
}
