'use client';

import {useEffect, useState} from 'react';
import {QueueControls} from './queue-controls';
import Link from 'next/link';
import {ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, Focus, Inbox, ListOrdered, LoaderCircle, Plus, Search, Video} from 'lucide-react';
import {canReview, NEED_DOMAINS, type Incident, type NeedDomain} from '../types/domain';
import {formatDate} from '../lib/dates';
import {queueRank, sortIncidents} from '../hooks/incident-feed';
import {errorMessage} from '../hooks/api';
import {useWorkspace} from './workspace-provider';
import {incidentLocationLabel, needNames, queuePriorityLabel} from './domain-format';
import {Button} from './ui/button';
import {IncidentCard} from './incident-card';
import {IncidentDetail} from './incident-detail';
import {Modal} from './modal';
import {DuplicateReview} from './duplicate-review';
import {OperationalOverview} from './operational-overview';
import styles from './dashboard.module.css';
import './system-status.css';

const lanes = [
  {value: 'all', label: 'All signals'},
  {value: 'critical', label: 'Critical'},
  {value: 'verification', label: 'To verify'},
  {value: 'unassessed', label: 'Unassessed'},
  {value: 'food_water', label: 'Food & water'},
  {value: 'rescue_evacuation', label: 'Rescue'},
] as const;
type Filter = typeof lanes[number]['value'];
const queueReviewLabels:Record<Incident['verificationStatus'],string> = {
  needs_verification: 'To verify',
  confirmed: 'Confirmed',
  rejected: 'Rejected',
};

function inLane(incident: Incident, filter: Filter) {
  switch (filter) {
    case 'all': return true;
    case 'critical': return queueRank(incident) <= 1;
    case 'verification': return incident.verificationStatus === 'needs_verification';
    case 'unassessed': return incident.severity === null;
    default: return incident.needs.some(need => need.domain === filter && need.status !== 'RESOLVED');
  }
}

function matchesQuery(incident: Incident, query: string) {
  if (!query) return true;
  return [incident.title, incident.reportedLocation, ...incident.reports.flatMap(report => [report.originalText, report.reportedLocation]),
    ...incident.needs.flatMap(need => [need.title, needNames[need.domain]])]
    .some(value => value?.toLowerCase().includes(query));
}

export function Dashboard({onIntake}: {onIntake?: (mode: 'text' | 'media') => void}) {
  const workspace = useWorkspace();
  const {incidents, profile, loading:feedLoading, error, demo, busy, watchIncident, pending} = workspace;
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState<NeedDomain | ''>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<'focus' | 'review' | null>(null);
  const [duplicate, setDuplicate] = useState<{sourceId: string; candidateId: string} | null>(null);
  const [paging, setPaging] = useState(false);
  const [queryPending,setQueryPending]=useState(!demo);
  const loading=feedLoading||queryPending;
  const loadedIds = new Set(incidents.map(item => item.id));
  const queryIds=workspace.queryIds?new Set(workspace.queryIds):null;
  const active = incidents.filter(item => item.status === 'active' && (demo||!queryIds||queryIds.has(item.id)) &&
    (!item.canonicalIncidentId || !loadedIds.has(item.canonicalIncidentId)));
  const searchTerm = query.trim().toLowerCase();
  const visible = demo?active.filter(incident => inLane(incident, filter) &&
    (!domain || incident.needs.some(need => need.domain === domain && need.status !== 'RESOLVED')) &&
    matchesQuery(incident, searchTerm)):active;
  const priorityQueue = sortIncidents(visible).slice(0, 4);
  // Keep a review anchored to its source as other operators update the queue.
  const selected = incidents.find(item => item.id === selectedId) ?? (overlay ? undefined : visible[0]);
  const position = visible.findIndex(item => item.id === selected?.id);
  const unassessed = active.filter(item => inLane(item, 'unassessed')).length;
  const duplicateSource = duplicate && incidents.find(item => item.id === duplicate.sourceId);
  const duplicateCandidate = duplicate && incidents.find(item => item.id === duplicate.candidateId);
  const reviewId = overlay ? selected?.id ?? null : null;

  useEffect(() => {
    watchIncident(reviewId);
    return () => watchIncident(null);
  }, [reviewId, watchIncident]);

  const laneNeed=filter === 'food_water' || filter === 'rescue_evacuation' ? filter : undefined;
  const serverNeed = domain || laneNeed;
  const serverFilter = filter === 'food_water' || filter === 'rescue_evacuation' ? 'all' : filter;
  useEffect(() => {
    if (demo || !workspace.loadQuery) {setQueryPending(false);return;}
    let live=true;setQueryPending(true);
    const timer = setTimeout(() => {void workspace.loadQuery({status:'active',filter:serverFilter,q:query.trim()||undefined,need:serverNeed,laneNeed:domain?laneNeed:undefined}).catch(cause=>workspace.notify(errorMessage(cause))).finally(()=>{if(live)setQueryPending(false);});},250);
    return ()=>{live=false;clearTimeout(timer);};
  },[demo,workspace.loadQuery,serverFilter,serverNeed,laneNeed,query]);

  function chooseFilter(next: Filter) {
    setSelectedId(null);
    setFilter(next);

  }

  function resetFilters() {
    setQuery('');
    setDomain('');
    chooseFilter('all');
  }

  function openReview(incident: Incident) {
    setSelectedId(incident.id);
    setOverlay('review');
    void workspace.loadIncident(incident.id).catch(cause=>workspace.notify(errorMessage(cause)));
  }

  async function compareDuplicate(source: Incident, id: string) {
    try {
      const candidate = await workspace.loadIncident(id);
      setDuplicate({sourceId: source.id, candidateId: candidate.id});
    } catch (cause) {
      workspace.notify(errorMessage(cause));
    }
  }

  async function loadMore() {
    setPaging(true);
    try {
      await workspace.loadOlder();
    } catch (cause) {
      workspace.notify(errorMessage(cause));
    } finally {
      setPaging(false);
    }
  }

  const detailIncident = selected && demo && !selected.canonicalIncidentId ? {
    ...selected, reports: [...selected.reports, ...incidents.filter(item => item.canonicalIncidentId === selected.id).flatMap(item => item.reports)],
  } : selected;
  const detail = detailIncident && <IncidentDetail privateSources key={detailIncident.id} incident={detailIncident} profile={profile} busy={busy} demo={demo}
    onAction={(action, changes, notes) => workspace.act(detailIncident.id, action, changes, notes)}
    onNeed={workspace.updateNeed} onAudit={() => workspace.getAudit(detailIncident.id)} onAuditPage={cursor=>workspace.getAuditPage(detailIncident.id,cursor)}
    onDuplicate={id => void compareDuplicate(detailIncident, id)}/>;

  return <div className={styles.dashboard}>
    <header className={styles.masthead}>
      <span className={styles.date}><CalendarDays aria-hidden="true"/>{formatDate()}</span>
      <h1>Incident feed</h1>
      <div className={styles.actions} role="group" aria-label="Feed actions">
        {onIntake ? <>
          <button type="button" className={styles.newReport} onClick={() => onIntake('text')}><Plus/>New report</button>
          <button type="button" className={styles.addMedia} onClick={() => onIntake('media')}><Video/>Add media</button>
        </> : <>
          <Link className={styles.newReport} href="/intake"><Plus/>New report</Link>
          <Link className={styles.addMedia} href="/intake?mode=media"><Video/>Add media</Link>
        </>}
        <button type="button" className={styles.focus} disabled={!visible.length || loading} onClick={() => {
          setSelectedId(position >= 0 && selected ? selected.id : visible[0].id);
          setOverlay('focus');
        }}><Focus aria-hidden="true"/>Focus view</button>
      </div>
    </header>
    <div className={styles.toolbar}>
      <div className={styles.lanes} role="group" aria-label="Incident filters">
        {lanes.map(lane => <button type="button" key={lane.value} aria-pressed={filter === lane.value} aria-label={lane.label} onClick={() => chooseFilter(lane.value)}>
          {lane.value === 'all' ? 'All reports' : lane.label}
        </button>)}
      </div>
      <label className={styles.search}><Search aria-hidden="true"/><span className="sr-only">Search incidents</span>
        <input type="search" placeholder="Search reports" maxLength={200} value={query} onChange={event => {setQuery(event.target.value); setSelectedId(null);}}/>
      </label>
      <select className={styles.select} aria-label="Filter by need domain" value={domain} onChange={event => {setDomain(event.target.value as NeedDomain | ''); setSelectedId(null);}}>
        <option value="">Every need</option>{NEED_DOMAINS.map(value => <option key={value} value={value}>{needNames[value]}</option>)}
      </select>
    </div>
    <QueueControls query={{status:'active',filter:serverFilter,q:query.trim()||undefined,need:serverNeed,laneNeed:domain?laneNeed:undefined}}/>
    <p className="detail-note" role="status">{demo?'Synthetic browser session':`Updates: ${workspace.connection??'connecting'} · ${workspace.lastSyncedAt?'Last checked '+new Date(workspace.lastSyncedAt).toLocaleTimeString():'Checking freshness…'}`} · {error?'Completeness unavailable until a refresh succeeds.':loading?'Checking query completeness…':workspace.nextCursor?'More matching incidents available.':'All matching incidents loaded.'}</p>
    <div className={styles.grid}>
      <section className={styles.stream} aria-label="Incident feed">
        <div className={styles.resultLine}><span role="status">{loading ? 'Loading reports…' : visible.length + (visible.length === 1 ? ' incident in view' : ' incidents in view')}</span>
          {(filter !== 'all' || query || domain) && <button type="button" onClick={resetFilters}>Clear filters</button>}
        </div>
        {(workspace.stats?.unassessed ?? 0) > unassessed && filter !== 'unassessed' &&
          <button type="button" className="arrival-button" onClick={() => chooseFilter('unassessed')}><Inbox aria-hidden="true"/>{workspace.stats?.unassessed ?? unassessed} awaiting severity assessment</button>}
        {pending.length > 0 && <button type="button" className="arrival-button" onClick={workspace.showArrivals}><ArrowDown aria-hidden="true"/>Show new arrivals ({pending.length})</button>}
        {error && <div className="error-notice" role="alert">{error}<button onClick={() => void workspace.reload()}>Retry</button></div>}
        {loading ? <div className="loading-state"><LoaderCircle className="spin" aria-hidden="true"/>Opening your incident feed…</div> :
          visible.length ? <div className={styles.list}>{visible.map((item, index) => <IncidentCard key={item.id} incident={item}
            lead={index === 0} demo={demo} onReview={() => openReview(item)}/>)}</div> :
          <div className="empty-state"><Inbox aria-hidden="true"/><strong>No incidents in this view.</strong>
            <p>{filter !== 'all' || query || domain ? 'Try another filter or search term.' : 'New reports will appear here.'}</p></div>}
        {workspace.nextCursor && <Button variant="outline" disabled={paging} onClick={() => void loadMore()}>{paging ? 'Loading…' : 'Load more incidents'}</Button>}
      </section>
      <aside className={styles.sidebar} aria-label="Queue tools">
        <section className={styles.queue} aria-labelledby="priority-queue-heading">
          <header><ListOrdered aria-hidden="true"/><h2 id="priority-queue-heading">Priority queue</h2></header>
          <ol>{priorityQueue.map((item, index) => {
            const rank = queueRank(item);
            return <li key={item.id}><button type="button" onClick={() => openReview(item)}>
              <span className={styles.ordinal}>{String(index + 1).padStart(2, '0')}</span>
              <span className={styles.queueEntry}>
                <strong>{item.title}</strong>
                <small>{incidentLocationLabel(item)}</small>
                <span className={styles.queueStatus}>
                  <span className={styles.queuePriority} data-rank={rank}>{queuePriorityLabel(rank)}</span>
                  <span>{queueReviewLabels[item.verificationStatus]}</span>
                </span>
              </span>
              <ArrowUpRight aria-hidden="true"/>
            </button></li>;
          })}</ol>
          {!visible.length && <p>{loading ? 'Loading…' : 'No matching reports'}</p>}

        </section>
        <OperationalOverview stats={workspace.stats} incidents={incidents} demo={demo} loading={loading}/>
        {canReview(profile.role) && <nav className="operations-links" aria-label="Operations tools">
          <Link href={demo?'/demo?view=system':'/system'}>System status</Link>
          {!demo && <Link href="/resources">Resource inventory</Link>}
        </nav>}
      </aside>
    </div>
    {overlay === 'focus' && <Modal title="Focus view" onClose={() => setOverlay(null)} wide>
      {selected ? <div className={styles.reader}>
        <div className={styles.readerControls}>
          <span aria-live="polite">{position < 0 ? 'Outside current filter' : 'Report ' + (position + 1) + ' of ' + visible.length}</span>
          <button type="button" aria-label="Previous report" disabled={position <= 0} onClick={() => setSelectedId(visible[position - 1].id)}><ArrowLeft aria-hidden="true"/></button>
          <button type="button" aria-label="Next report" disabled={position < 0 || position + 1 >= visible.length} onClick={() => setSelectedId(visible[position + 1].id)}><ArrowRight aria-hidden="true"/></button>
        </div>
        <IncidentCard key={selected.id} incident={selected} demo={demo} onReview={() => openReview(selected)}/>
      </div> : <p className="modal-content">This report is no longer available.</p>}
    </Modal>}
    {overlay === 'review' && <Modal title="Review incident" onClose={() => setOverlay(null)}>{detail ?? <p className="modal-content">This report is no longer available.</p>}</Modal>}
    {duplicateSource && !duplicateSource.canonicalIncidentId && duplicateCandidate && <DuplicateReview
      key={[duplicateSource.id, duplicateSource.version, duplicateCandidate.id, duplicateCandidate.version].join('/')}
      source={duplicateSource} candidate={duplicateCandidate} onClose={() => setDuplicate(null)}/>}
  </div>;
}
