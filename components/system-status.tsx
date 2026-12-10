'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {Activity, RefreshCw} from 'lucide-react';
import {errorMessage, request} from '../hooks/api';
import type {ProcessingOverview} from '../domains/operations/status';
import {useWorkspace} from './workspace-provider';
import {Button} from './ui/button';
import './system-status.css';

const queueLabels = {pending:'Queued',waiting_upload:'Waiting for attachments',processing:'Processing',done:'Completed',failed:'Failed'};
const eventLabels = {queued:'Queued', waiting_upload:'Waiting for attachments', claimed:'Worker started', reclaimed:'Lease recovered',
  requeued:'Queued again', completed:'Completed', failed:'Failed'};
const formatTime = (value:string) => new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(value))+' IST';
const rate = (count:number,total:number) => total ? Math.round(100*count/total)+'% ('+count+'/'+total+')' : 'No sample';

export function SystemStatus() {
  const {demo} = useWorkspace();
  const [data,setData] = useState<ProcessingOverview|null>(null);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [loading,setLoading] = useState(false);
  const [retrying,setRetrying] = useState<string|null>(null);
  const pending = useRef<AbortController|null>(null);
  const mounted = useRef(false);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    try {
      const next = await request<ProcessingOverview>('/api/system',{signal:controller.signal});
      if (!controller.signal.aborted) {setData(next);setError('');}
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (!controller.signal.aborted) {setLoading(false);pending.current=null;}
    }
  },[]);
  useEffect(() => {
    if (demo) return;
    mounted.current=true;
    void refresh();
    const timer = setInterval(() => {if (!document.hidden && !pending.current) void refresh();},30000);
    return () => {mounted.current=false;clearInterval(timer);pending.current?.abort();};
  },[demo,refresh]);

  async function retry(job:ProcessingOverview['deadLetters'][number]) {
    setRetrying(job.id);setNotice('');
    try {
      await request('/api/system',{method:'POST',body:JSON.stringify({jobId:job.id,generation:job.generation})});
      setNotice('Job '+job.id.slice(0,8)+' has been queued for another processing attempt.');
    } catch (cause) {setNotice(errorMessage(cause));}
    finally {if (mounted.current) {await refresh();setRetrying(null);}}
  }
  return <div className="system-status">
    <div className="page-heading"><div><h1>System status</h1><p>Database connectivity, worker activity and reports that need a retry.</p></div>
      {!demo && <Button disabled={loading} onClick={()=>void refresh()} variant="outline"><RefreshCw aria-hidden="true"/>{loading?'Checking…':'Refresh'}</Button>}
    </div>
    {demo ? <section><Activity aria-hidden="true"/><h2>Synthetic demo</h2><p>Reports in this demo stay in your browser tab. The signed-in operations dashboard shows actual worker heartbeats, queue depth, processing times and failed jobs.</p><Link href="/demo">Return to incident feed</Link></section> : <>
      {error && <p className="error-notice" role="alert">Unable to refresh system status. {error}{data && ' The last successful reading is shown below.'}</p>}
      {!data && !error && <p role="status">Checking the processing database…</p>}
      {data && <>
        <p>Database responded at <time dateTime={data.observedAt}>{formatTime(data.observedAt)}</time>. Data refreshes every 30 seconds.</p>
        <section><h2>Workers and queue</h2>
          <p>{data.workers ? data.workers+' active · '+data.configuredWorkers+' with AI credentials configured' : 'No worker heartbeat in the past 90 seconds.'}
            {' '}Last heartbeat {data.lastPulse ? formatTime(data.lastPulse) : 'unavailable'}.</p>
          <dl>{Object.entries(queueLabels).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{data.queue[key as keyof typeof queueLabels]??0}</dd></div>)}</dl>
        </section>
        <section><h2>Last 24 hours</h2><dl>
          <div><dt>Completed runs</dt><dd>{data.completed}</dd></div><div><dt>Failed runs</dt><dd>{data.failed}</dd></div>
          <div><dt>Reclaimed leases</dt><dd>{data.reclaimed}</dd></div>
          <div><dt>Automatic retry recovery</dt><dd>{data.recoverySample ? Math.round(data.recovered*100/data.recoverySample)+'%' : 'No sample'}</dd>
            <small>{data.recovered} completed of {data.recoverySample} finished runs with multiple attempts</small></div>
          <div><dt>95th percentile admission to completion</dt><dd>{data.p95Millis===null?'No sample':(data.p95Millis/1000).toFixed(1)+' s'}</dd></div>
          <div><dt>95th percentile model extraction time</dt><dd>{data.inferenceP95Millis===null?'No sample':(data.inferenceP95Millis/1000).toFixed(1)+' s'}</dd></div>
          <div><dt>Failed or fallback assessments</dt><dd>{data.fallbacks} / {data.assessments}</dd></div>
        </dl><p>AI calls reserved across all time <strong>{data.reservedCalls}</strong>. The counter includes transcription and translation calls.</p></section>
        <section><h2>Operator review agreement</h2><p>First confirmed priorities for individual model assessments in the past 24 hours. Operators could see the AI suggestion during review.</p><dl>
          <div><dt>Priority agreement</dt><dd>{rate(data.agreed,data.reviewed)}</dd></div>
          <div><dt>Critical reports missed by the model</dt><dd>{rate(data.missedCritical,data.reviewedCritical)}</dd></div>
          <div><dt>False critical escalations</dt><dd>{rate(data.falseEscalations,data.reviewed-data.reviewedCritical)}</dd></div>
        </dl></section>
        <section><h2>Failed jobs</h2><p>{data.deadLetters.length?'Oldest failures first. Retrying reuses the original report.':'No reports are waiting in the dead-letter queue.'}</p>
          <p role="status">{notice}</p>
          <ul>{data.deadLetters.map(job=><li key={job.id}><div><Link href={'/incidents/'+job.incidentId}>Review incident {job.incidentId.slice(0,8)}</Link>
            <small>Job {job.id.slice(0,8)} · {job.runAttempt} attempts · {formatTime(job.updatedAt)}</small></div>
            <Button variant="outline" disabled={retrying!==null} onClick={()=>void retry(job)}>{retrying===job.id?'Queuing…':'Retry job'}</Button></li>)}</ul>
          {(data.queue.failed??0)>data.deadLetters.length && <small>Showing the oldest {data.deadLetters.length} of {data.queue.failed} failures.</small>}
        </section>
        <section><h2>Recent processing events</h2>{!data.events.length && <p>Events will appear when the queue processes a report.</p>}
          <ol>{data.events.map(event=><li key={event.id}><div>{eventLabels[event.event]}<small>Job {event.jobId.slice(0,8)} · generation {event.generation}</small></div><time dateTime={event.at}>{formatTime(event.at)}</time></li>)}</ol>
        </section>
      </>}
    </>}
  </div>;
}
