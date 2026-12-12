'use client';

import {useEffect,useState, useTransition, type ReactNode} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowLeft, ArrowUpRight, FileText, MapPin, Paperclip, RefreshCw, Video} from 'lucide-react';
import {createClient} from '../lib/supabase/browser';
import {errorMessage} from '../hooks/api';
import {DISCLAIMER, type ReportReceipt} from '../types/domain';
import {Brand} from './brand';
import {useWorkspace} from './workspace-provider';
import {CitizenDelivery, useCitizenOutbox} from './citizen-outbox';
import {Intake} from './intake';
import {NearbyReports} from './nearby-reports';
import {CitizenAreaProvider,CitizenAreaTrigger,CitizenWeather,useSavedArea} from './citizen-area';
import {ReportLocationRevocations,ReportLocationSharing} from './report-location-sharing';
import {RescueTrackingPanel} from './rescue-tracking';
import {RescueLocationRevocations} from '../hooks/use-rescue-gps';
import {bindNotificationOwner} from '../domains/notifications/device';
import {PrivateReportSource} from './private-report-source';
import './citizen.css';

export function CitizenShell({children, reporting = false}: {children: ReactNode; reporting?: boolean}) {
  const {demo, profile} = useWorkspace();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');
  const home = demo ? '/demo?view=citizen' : '/citizen';
  useEffect(()=>{if(!demo)void bindNotificationOwner(profile.id).catch(()=>{});},[demo,profile.id]);
  async function signOut() {
    setSigningOut(true);
    setError('');
    window.dispatchEvent(new Event('sahay-before-signout'));
    let replaced=false,signedOut=false,unsubscribe=()=>{};
    try {
      const client=createClient();
      const {data:{subscription}}=client.auth.onAuthStateChange((event,next)=>{
        if(event==='SIGNED_OUT')signedOut=true;
        else if(next?.user.id && (next.user.id!==profile.id || signedOut && event==='SIGNED_IN'))replaced=true;
      });
      unsubscribe=()=>subscription.unsubscribe();
      if(replaced)return;
      const result = await client.auth.signOut();
      if (result.error) throw result.error;
      await bindNotificationOwner(null,profile.id).catch(()=>{});
      if(replaced)return;
      router.replace('/login');
      router.refresh();
    } catch (cause) {
      if(replaced)return;
      try {
        const checked=await createClient().auth.getUser();
        if (!replaced && !checked.error && checked.data.user?.id===profile.id) setSigningOut(false);
      } catch { /* Keep private screens hidden until the account can be verified. */ }
      if(!replaced)setError(errorMessage(cause));
    } finally {unsubscribe();}
  }
  return <CitizenAreaProvider owner={profile.id} demo={demo} key={profile.id}><div className="citizen-shell">
    <a className="skip-link" href="#citizen-main">Skip to content</a>
    <header className="citizen-bar"><div>
      {signingOut ? <Brand/> : <Link href={home} aria-label="SAHAY citizen dashboard"><Brand/></Link>}
      {!signingOut && <CitizenAreaTrigger/>}
      <nav aria-label="Citizen navigation">
        {!signingOut && <>
        <Link href={demo ? '/demo?view=rescue' : '/rescue'}>Rescue tasks</Link>
        {(demo || profile.role !== 'citizen') && <Link href={demo ? '/demo' : '/dashboard'}>Control room{demo ? ' demo' : ''} <ArrowUpRight aria-hidden="true"/></Link>}
        {!demo && <button disabled={signingOut} onClick={() => void signOut()}>{signingOut ? 'Signing out…' : 'Sign out'}</button>}
        </>}
      </nav>
    </div></header>
    <div className="citizen-safety">{demo ? 'Synthetic demo · Use fictional reports only' : 'Decision-support prototype'} · No emergency dispatch</div>
    <main id="citizen-main" tabIndex={-1} className="citizen-main">
      {error && <p role="alert" className="error-notice">{error}</p>}
      {signingOut ? <div role="status"><p>Signing out… Location collection has stopped.</p>
        {error && <button type="button" onClick={()=>void signOut()}>Retry sign out</button>}
      </div> : <>
      {!demo && <CitizenDelivery/>}
      <ReportLocationRevocations ownerId={profile.id} demo={demo}/>
      <RescueLocationRevocations ownerId={profile.id} demo={demo}/>
      {reporting && <Link className="citizen-back" href={home}><ArrowLeft aria-hidden="true"/> My reports</Link>}
      {children}
      </>}
    </main>
    <footer className="citizen-foot">{DISCLAIMER}</footer>
  </div></CitizenAreaProvider>;
}

const statusLabels: Record<ReportReceipt['review_status'], string> = {
  received: 'Awaiting review', reviewed: 'Reviewed', rejected: 'Rejected', resolved: 'Resolved',
};

export function CitizenDashboard({receipts, page = 0, hasOlder = false, failed = false}: {
  receipts: (ReportReceipt & {assessment?:string})[]; page?: number; hasOlder?: boolean; failed?: boolean;
}) {
  const {demo, profile} = useWorkspace();
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const outbox = useCitizenOutbox();
  const [compose,setCompose] = useState<'text'|'media'|null>(null);
  const [trackingReport,setTrackingReport] = useState<string|null>(null);
  const area=useSavedArea();
  const intake = demo ? '/demo?view=citizen&mode=' : '/citizen/report?mode=';
  if (compose) return <>
    <button type="button" className="citizen-back" onClick={() => setCompose(null)}><ArrowLeft aria-hidden="true"/> My reports</button>
    <Intake citizen initialMode={compose} onComplete={() => setCompose(null)}/>
  </>;
  return <>
    <section className="citizen-intro">
      <h1>Citizen dashboard</h1>
      {profile.awaitingStaffApproval && <aside className="staff-pending">
        <strong>Control-room access requested</strong>
        <p>You can send and track reports here while an administrator reviews your request.</p>
      </aside>}
      <p>Share what’s happening near you. Follow your report as the control room reviews it.</p>
      <div className="citizen-actions">
        <Link href={intake+'text'} onClick={event => {if (outbox && !navigator.onLine) {event.preventDefault();setCompose('text');}}}><FileText aria-hidden="true"/> Write a report</Link>
        <Link href={intake+'media'} onClick={event => {if (outbox && !navigator.onLine) {event.preventDefault();setCompose('media');}}}><Video aria-hidden="true"/> Add media</Link>
      </div>
    </section>
    <CitizenWeather/>
    <section aria-labelledby="my-reports" aria-busy={refreshing} className="citizen-reports">
      <header><h2 id="my-reports">My reports</h2>
        {!demo && <button disabled={refreshing || outbox?.online === false} onClick={() => startRefresh(() => router.refresh())}>
          <RefreshCw aria-hidden="true"/>{refreshing ? 'Refreshing…' : 'Refresh status'}</button>}
      </header>
      {failed ? <p role="alert">Your reports could not be loaded. Use Refresh status to try again.</p> :
        receipts.length ? <ul>{receipts.map(report => <li key={report.id}>
          <div className="receipt-top"><span>Receipt {report.id.slice(0,8).toUpperCase()}</span>
            <strong className={'receipt-state '+report.review_status}>{statusLabels[report.review_status]}</strong></div>
          <p dir="auto">{report.message || (report.attachment_count ? 'Media report' : 'Report without a caption')}</p>
          <div className="receipt-meta">
            {!demo && <span>{report.assessment === 'ready' ? 'Processing complete' : `Assessment ${report.assessment ?? 'status unavailable'}`}</span>}
            <time dateTime={report.submitted_at}>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(report.submitted_at))} IST</time>
            <span><MapPin aria-hidden="true"/>{report.place || 'Location unknown'}</span>
            {report.attachment_count > 0 && <span><Paperclip aria-hidden="true"/>{report.attachment_count} {report.attachment_count === 1 ? 'attachment' : 'attachments'}</span>}
          </div>
          <PrivateReportSource reportId={report.id}/>
          <ReportLocationSharing key={report.id} reportId={report.id} ownerId={profile.id} demo={demo}/>
          <div className="report-location">
            <button type="button" className="location-toggle" aria-expanded={trackingReport===report.id}
              aria-controls={'rescue-'+report.id} onClick={()=>setTrackingReport(previous=>previous===report.id?null:report.id)}>Private rescue tracking</button>
            {trackingReport===report.id && <div id={'rescue-'+report.id}>
              <RescueTrackingPanel key={profile.id+':'+report.id} reportId={report.id} ownerId={profile.id} demo={demo} mode="owner"/>
            </div>}
          </div>
        </li>)}</ul> : <div className="citizen-empty"><FileText aria-hidden="true"/>
          <h3>{page ? 'No older reports' : 'No reports yet'}</h3>
          <p>{page ? 'Go back to see more recent submissions.' : 'Your submissions and their review status will appear here.'}</p>
        </div>}
      {(page > 0 || hasOlder) && <nav aria-label="Report pages" className="receipt-pages">
        {page > 0 && <Link href={'/citizen?page='+(page-1)}>Newer reports</Link>}
        {hasOlder && <Link href={'/citizen?page='+(page+1)}>Older reports</Link>}
      </nav>}
    </section>
    <NearbyReports area={area}/>
  </>;
}
