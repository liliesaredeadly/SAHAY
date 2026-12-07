'use client';

import {useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, Check, ClipboardCheck, Focus, Inbox, LifeBuoy, LoaderCircle, Plus, Search, UtensilsCrossed, Video} from 'lucide-react';
import {NEED_DOMAINS, type Incident, type NeedDomain} from '../types/domain';
import {formatDate} from '../lib/dates';
import {queueRank} from '../hooks/incident-feed';
import {errorMessage} from '../hooks/api';
import {useWorkspace} from './workspace-provider';
import {needNames} from './domain-format';
import {Button} from './ui/button';
import {IncidentCard} from './incident-card';
import {IncidentDetail} from './incident-detail';
import {Modal} from './modal';
import {DuplicateReview} from './duplicate-review';
import {OperationalOverview} from './operational-overview';
import styles from './dashboard.module.css';

const lanes = [
  {value: 'all', label: 'All signals'},
  {value: 'critical', label: 'Critical'},
  {value: 'verification', label: 'To verify'},
  {value: 'unassessed', label: 'Unassessed'},
  {value: 'food_water', label: 'Food & water'},
  {value: 'rescue_evacuation', label: 'Rescue'},
] as const;
type Filter = typeof lanes[number]['value'];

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
  const {incidents, profile, loading, error, demo, busy, watchIncident, pending} = workspace;
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState<NeedDomain | ''>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<'focus' | 'review' | null>(null);
  const [duplicate, setDuplicate] = useState<{sourceId: string; candidateId: string} | null>(null);
  const [paging, setPaging] = useState(false);
  const rail = useRef<HTMLElement>(null);
  const loadedIds = new Set(incidents.map(item => item.id));
  const active = incidents.filter(item => item.status === 'active' &&
    (!item.canonicalIncidentId || !loadedIds.has(item.canonicalIncidentId)));
  const searchTerm = query.trim().toLowerCase();
  const visible = active.filter(incident => inLane(incident, filter) &&
    (!domain || incident.needs.some(need => need.domain === domain && need.status !== 'RESOLVED')) &&
    matchesQuery(incident, searchTerm));
  // Keep a review anchored to its source as other operators update the queue.
  const selected = incidents.find(item => item.id === selectedId) ?? (overlay ? undefined : visible[0]);
  const first = visible[0];
  const position = visible.findIndex(item => item.id === selected?.id);
  const unassessed = active.filter(item => inLane(item, 'unassessed')).length;
  const duplicateSource = duplicate && incidents.find(item => item.id === duplicate.sourceId);
  const duplicateCandidate = duplicate && incidents.find(item => item.id === duplicate.candidateId);
  const reviewId = selected?.id ?? null;

  useEffect(() => {
    if (reviewId && selectedId === null) setSelectedId(reviewId);
    watchIncident(reviewId);
    return () => watchIncident(null);
  }, [reviewId, selectedId, watchIncident]);

  function chooseFilter(next: Filter) {
    setSelectedId(null);
    setFilter(next);
    const serverFilter = next === 'food_water' || next === 'rescue_evacuation' ? 'all' : next;
    void workspace.loadFilter(serverFilter).catch(cause => workspace.notify(errorMessage(cause)));
  }

  function resetFilters() {
    setQuery('');
    setDomain('');
    chooseFilter('all');
  }

  function openReview(incident: Incident) {
    setSelectedId(incident.id);
    if (window.matchMedia('(max-width: 1020px)').matches) {
      setOverlay('review');
    } else {
      setOverlay(null);
      requestAnimationFrame(() => rail.current?.focus());
    }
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

  const detail = selected && <IncidentDetail key={selected.id} incident={selected} profile={profile} busy={busy} demo={demo}
    onAction={(action, changes, notes) => workspace.act(selected.id, action, changes, notes)}
    onNeed={workspace.updateNeed} onAudit={() => workspace.getAudit(selected.id)}
    onDuplicate={id => void compareDuplicate(selected, id)}/>;

  return <div className={styles.dashboard}>
    <header className={styles.masthead}>
      <div className={styles.terrain} aria-hidden="true"/>
      <div className={styles.mastCopy}>
        <span className={styles.date}><CalendarDays aria-hidden="true"/>{formatDate()}</span>
        <h1>Incident <em>feed</em></h1>
        <div className={styles.heroActions}>
          <Button className={styles.focusButton} disabled={!visible.length || loading} onClick={() => {
            setSelectedId(position >= 0 && selected ? selected.id : visible[0].id);
            setOverlay('focus');
          }}><Focus aria-hidden="true"/>Focus view</Button>
          {onIntake ? <Button className={styles.newButton} variant="outline" onClick={() => onIntake('text')}><Plus aria-hidden="true"/>New report</Button> :
            <Button className={styles.newButton} variant="outline" asChild><Link href="/intake"><Plus aria-hidden="true"/>New report</Link></Button>}
        </div>
      </div>
      {first && !loading && <button type="button" className={styles.leadReport} onClick={() => openReview(first)}>
        <span>First in view</span><strong>{first.title}</strong><ArrowUpRight aria-hidden="true"/>
      </button>}
    </header>

    <OperationalOverview stats={workspace.stats} incidents={incidents} demo={demo} loading={loading}/>

    <div className="feed-grid">
      <section className="feed-stream" aria-label="Incident feed">
        <header className={styles.sectionHead}><h2>Priority queue</h2>
          {onIntake ? <button type="button" className={styles.mediaLink} onClick={() => onIntake('media')}><Video aria-hidden="true"/>Add media</button> :
            <Link className={styles.mediaLink} href="/intake?mode=media"><Video aria-hidden="true"/>Add media</Link>}
        </header>
        <div className={styles.lanes} role="group" aria-label="Incident filters">
          {lanes.map(lane => {
            const Icon = lane.value === 'food_water' ? UtensilsCrossed : lane.value === 'rescue_evacuation' ? LifeBuoy : null;
            return <button type="button" key={lane.value} className={styles.lane} data-lane={lane.value}
              aria-pressed={filter === lane.value} aria-label={lane.label} onClick={() => chooseFilter(lane.value)}>
              <span className={styles.ring}>{Icon ? <Icon aria-hidden="true"/> : loading ? '—' : active.filter(item => inLane(item, lane.value)).length}
                {filter === lane.value && <Check className={styles.laneCheck} aria-hidden="true"/>}
              </span><span>{lane.label}</span>
            </button>;
          })}
        </div>
        <div className="filter-row">
          <label className="search-input"><Search aria-hidden="true"/><span className="sr-only">Search incidents</span>
            <input type="search" placeholder="Search place, report or need" maxLength={200} value={query} onChange={event => {setQuery(event.target.value); setSelectedId(null);}}/>
          </label>
          <select className="select-input" aria-label="Filter by need domain" value={domain} onChange={event => {setDomain(event.target.value as NeedDomain | ''); setSelectedId(null);}}>
            <option value="">Every need</option>{NEED_DOMAINS.map(value => <option key={value} value={value}>{needNames[value]}</option>)}
          </select>
        </div>
        <div className={styles.resultLine}><span role="status">{loading ? 'Loading reports…' : visible.length + (visible.length === 1 ? ' incident in view' : ' incidents in view')}</span>
          {(filter !== 'all' || query || domain) && <button type="button" onClick={resetFilters}>Clear filters</button>}
        </div>
        {(workspace.stats?.unassessed ?? 0) > unassessed && filter !== 'unassessed' &&
          <button type="button" className="arrival-button" onClick={() => chooseFilter('unassessed')}><Inbox aria-hidden="true"/>{workspace.stats?.unassessed ?? unassessed} awaiting severity assessment</button>}
        {pending.length > 0 && <button type="button" className="arrival-button" onClick={workspace.showArrivals}><ArrowDown aria-hidden="true"/>Show new arrivals ({pending.length})</button>}
        {error && <div className="error-notice" role="alert">{error}<button onClick={() => void workspace.reload()}>Retry</button></div>}
        {loading ? <div className="loading-state"><LoaderCircle className="spin" aria-hidden="true"/>Opening your incident feed…</div> :
          visible.length ? <div className="incident-list">{visible.map(item => <IncidentCard key={item.id} incident={item}
            selected={item.id === selected?.id} onReview={() => openReview(item)}/>)}</div> :
          <div className="empty-state"><Inbox aria-hidden="true"/><strong>No incidents in this view.</strong>
            <p>{filter !== 'all' || query || domain ? 'Try another filter or search term.' : 'New reports will appear here.'}</p></div>}
        {workspace.nextCursor && <Button variant="outline" disabled={paging} onClick={() => void loadMore()}>{paging ? 'Loading…' : 'Load more incidents'}</Button>}
      </section>
      <aside className="review-rail" ref={rail} tabIndex={-1} aria-label="Review desk">
        <header className={styles.sectionHead}><h2>Review desk</h2><span className={styles.operator}><span/>{profile.displayName}</span></header>
        {detail && !overlay ? detail : <div className="empty-state"><ClipboardCheck aria-hidden="true"/><strong>Select a report to review its evidence.</strong></div>}
      </aside>
    </div>
    {overlay === 'focus' && <Modal title="Focus view" onClose={() => setOverlay(null)} wide>
      {selected ? <div className={styles.reader}>
        <div className={styles.readerControls}>
          <span aria-live="polite">{position < 0 ? 'Outside current filter' : 'Report ' + (position + 1) + ' of ' + visible.length}</span>
          <button type="button" aria-label="Previous report" disabled={position <= 0} onClick={() => setSelectedId(visible[position - 1].id)}><ArrowLeft aria-hidden="true"/></button>
          <button type="button" aria-label="Next report" disabled={position < 0 || position + 1 >= visible.length} onClick={() => setSelectedId(visible[position + 1].id)}><ArrowRight aria-hidden="true"/></button>
        </div>
        <IncidentCard key={selected.id} incident={selected} selected={false} onReview={() => openReview(selected)}/>
      </div> : <p className="modal-content">This report is no longer available.</p>}
    </Modal>}
    {overlay === 'review' && <Modal title="Review incident" onClose={() => setOverlay(null)}>{detail ?? <p className="modal-content">This report is no longer available.</p>}</Modal>}
    {duplicateSource && duplicateCandidate && <DuplicateReview
      key={[duplicateSource.id, duplicateSource.version, duplicateCandidate.id, duplicateCandidate.version].join('/')}
      source={duplicateSource} candidate={duplicateCandidate} onClose={() => setDuplicate(null)}/>}
  </div>;
}
