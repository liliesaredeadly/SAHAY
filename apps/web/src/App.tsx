import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, Bookmark, CheckCheck, ClipboardCheck, Home, Inbox, LoaderCircle, MapPin, MessageSquare, Play, Plus, Search, ShieldCheck, Video, X } from 'lucide-react';
import type { AppStatus, Report, ReportPage, ReviewAction } from '../../../packages/core/src/types';
import { api, ApiError, errorMessage, reviewReport } from './api';
import { capitalise, matchesView, mergeSnapshot, type FeedSnapshot, type FeedView } from './feed';
import { Composer } from './Composer';
import { ReportCard } from './ReportCard';
import { ReviewPanel } from './ReviewPanel';
import { Modal } from './Modal';
import { TrustPanel } from './TrustPanel';
import { DuplicateReview } from './DuplicateReview';

const emptyFeed:FeedSnapshot={items:[],pending:[],initialized:false};
const emptyCounts:ReportPage['counts']={critical:0,high:0,medium:0,low:0,unassessed:0,needsVerification:0,video:0};
const viewNames:Record<FeedView,string>={all:'Field feed',critical:'Critical reports',needs_verification:'For verification',unassessed:'Unassessed intake',video:'Video reports',saved:'Saved for follow-up',reviewed:'Review history',missing_location:'Unknown locations'};
const navItems=[{view:'all',label:'For review',Icon:Home},{view:'video',label:'Video reports',Icon:Video},{view:'saved',label:'Saved for follow-up',Icon:Bookmark},{view:'reviewed',label:'Review history',Icon:CheckCheck}] as const;

export default function App() {
 const [status,setStatus]=useState<AppStatus|null>(null),[statusError,setStatusError]=useState(false);
 const [sessionReady,setSessionReady]=useState(false);
 const [view,setView]=useState<FeedView>('all'),[search,setSearch]=useState(''),[query,setQuery]=useState('');
 const [feed,setFeed]=useState<FeedSnapshot>(emptyFeed),[counts,setCounts]=useState(emptyCounts),[total,setTotal]=useState(0),[cursor,setCursor]=useState<string|null>(null);
 const [selected,setSelected]=useState<Report|null>(null),[mobileReview,setMobileReview]=useState(false),[loading,setLoading]=useState(true),[loadingMore,setLoadingMore]=useState(false),[feedError,setFeedError]=useState<string|null>(null);
 const [composer,setComposer]=useState<'text'|'video'|'bulk'|null>(null),[trust,setTrust]=useState(false),[toast,setToast]=useState<string|null>(null),[busyId,setBusyId]=useState<string|null>(null),[simulating,setSimulating]=useState(false);
 const [noteTarget,setNoteTarget]=useState<Report|null>(null),[note,setNote]=useState(''),[noteError,setNoteError]=useState<string|null>(null);
 const [duplicate,setDuplicate]=useState<{source:Report;candidateId:string}|null>(null);
 const selectedRef=useRef<Report|null>(null),refreshRef=useRef<()=>Promise<void>>(async()=>{}),generation=useRef(0),toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null),busyRef=useRef(false);
 selectedRef.current=selected;
 const notify=useCallback((message:string)=>{if(toastTimer.current)clearTimeout(toastTimer.current);setToast(message);toastTimer.current=setTimeout(()=>setToast(null),9000);},[]);
 useEffect(()=>()=>{if(toastTimer.current)clearTimeout(toastTimer.current);},[]);
 useEffect(()=>{const timer=setTimeout(()=>setQuery(search.trim()),250);return ()=>clearTimeout(timer);},[search]);
 useEffect(()=>{const controller=new AbortController();void api<AppStatus>('/status',{signal:controller.signal}).then(data=>{setStatus(data);setStatusError(false);}).catch(()=>{if(!controller.signal.aborted)setStatusError(true);}).finally(()=>{if(!controller.signal.aborted)setSessionReady(true);});return ()=>controller.abort();},[]);
 const applyReport=useCallback((report:Report)=>{
  const replace=(items:Report[])=>items.map(item=>item.id===report.id&&report.version>=item.version?report:item);
  setFeed(current=>({...current,items:replace(current.items),pending:replace(current.pending)}));
  setSelected(current=>current?.id===report.id&&report.version>=current.version?report:current);
 },[]);
 useEffect(()=>{
  if(!sessionReady)return;
  const activeGeneration=++generation.current,controller=new AbortController();let inFlight=false,firstLoad=true;
  let events:EventSource|null=null;
  setFeed(emptyFeed);setCursor(null);setLoading(true);setFeedError(null);
  const refresh=async()=>{
   if(inFlight||controller.signal.aborted)return;inFlight=true;
   try{
    const params=new URLSearchParams({filter:view,search:query,limit:'30'});
    const page=await api<ReportPage>(`/reports?${params}`,{signal:controller.signal});
    if(controller.signal.aborted||generation.current!==activeGeneration)return;
    setFeed(current=>mergeSnapshot(current,page.reports));setCounts(page.counts);setTotal(page.total);setFeedError(null);
    if(!events&&typeof EventSource!=='undefined'){events=new EventSource('/api/events',{withCredentials:true});events.addEventListener('reports',()=>void refresh());}
    if(firstLoad)setCursor(page.nextCursor);
    const current=selectedRef.current;
    if(!current||(firstLoad&&!matchesView(current,view)))setSelected(page.reports.find(report=>matchesView(report,view))??null);
    else{
     const update=page.reports.find(report=>report.id===current.id);
     if(update)setSelected(previous=>previous?.id===update.id&&update.version>=previous.version?update:previous);
     else {
      const detail=await api<{report:Report}>(`/reports/${encodeURIComponent(current.id)}`,{signal:controller.signal});
      if(!controller.signal.aborted&&generation.current===activeGeneration)applyReport(detail.report);
     }
    }
    firstLoad=false;
   }catch(cause){if(!controller.signal.aborted&&generation.current===activeGeneration)setFeedError(errorMessage(cause));}
   finally{inFlight=false;if(!controller.signal.aborted&&generation.current===activeGeneration)setLoading(false);}
  };
  refreshRef.current=refresh;void refresh();
  const timer=setInterval(()=>{if(document.visibilityState!=='hidden')void refresh();},2500);
  const onVisible=()=>{if(document.visibilityState==='visible')void refresh();};document.addEventListener('visibilitychange',onVisible);
  return ()=>{controller.abort();clearInterval(timer);events?.close();document.removeEventListener('visibilitychange',onVisible);};
 },[sessionReady,view,query,applyReport]);
 const act=useCallback(async(report:Report,action:ReviewAction)=>{
  if(busyRef.current)throw new Error('A review action is already being saved.');
  busyRef.current=true;setBusyId(report.id);
  try{
   const updated=await reviewReport(report.id,action);applyReport(updated);
   notify(action.action==='confirm'?'Operator review recorded. Location verification remains separate.':action.action==='save'?(updated.saved?'Saved for follow-up.':'Removed from saved reports.'):action.action==='edit'?'Operator assessment recorded. The original source is preserved.':action.action==='reject'?'Report rejected from triage. Its history is preserved.':action.action==='undo'?'Rejection undone. The report is available for review.':action.action==='verify_location'?'Verified location recorded separately from triage.':'Operator note saved.');
   return updated;
  }catch(cause){
   if(cause instanceof ApiError&&cause.status===409){
    try{const data=await api<{report:Report}>(`/reports/${encodeURIComponent(report.id)}`);applyReport(data.report);}catch{}
    const message='This report changed. The latest version has been loaded; review it before trying again.';notify(message);throw new Error(message);
   }
   notify(errorMessage(cause));throw cause;
  }finally{busyRef.current=false;setBusyId(null);}
 },[applyReport,notify]);
 const save=useCallback((report:Report)=>{void act(report,{action:'save',version:report.version,saved:!report.saved}).catch(()=>{});},[act]);
 const openNote=useCallback((report:Report)=>{setNoteTarget(report);setNote(report.note??'');setNoteError(null);},[]);
 const select=useCallback((report:Report)=>{setSelected(report);if(window.matchMedia?.('(max-width: 950px)').matches)setMobileReview(true);},[]);
 const inspect=(id:string)=>{if(selectedRef.current)setDuplicate({source:selectedRef.current,candidateId:id});};
 const retry=async()=>{const current=selectedRef.current;if(!current)return;setBusyId(current.id);try{const data=await api<{report:Report}>(`/reports/${encodeURIComponent(current.id)}/retry`,{method:'POST',body:JSON.stringify({version:current.version})});applyReport(data.report);notify('Analysis queued again. Manual review remains available.');}catch(cause){if(cause instanceof ApiError&&cause.status===409){const data=await api<{report:Report}>(`/reports/${encodeURIComponent(current.id)}`);applyReport(data.report);notify('This report changed. Review the latest version before retrying.');}throw cause;}finally{setBusyId(null);}};
 const created=(reports:Report[])=>{
  notify(`${reports.length===1?'Report':'Reports'} received. Unassessed intake is open; missing facts remain Unknown.`);
  const ids=new Set(reports.map(report=>report.id));
  setView('unassessed');setSearch('');setQuery('');setFeed(current=>({items:[...reports,...current.items.filter(report=>!ids.has(report.id))],pending:current.pending.filter(report=>!ids.has(report.id)),initialized:true}));setSelected(reports[0]??null);
  if(view==='unassessed')void refreshRef.current();
 };
 const showArrivals=()=>{setFeed(current=>({items:[...current.pending,...current.items],pending:[],initialized:true}));notify('New reports added to the feed. Your selected review is unchanged.');};
 const loadMore=async()=>{
  if(!cursor)return;setLoadingMore(true);const currentGeneration=generation.current;
  try{const params=new URLSearchParams({filter:view,search:query,cursor,limit:'30'});const page=await api<ReportPage>(`/reports?${params}`);if(generation.current!==currentGeneration)return;setFeed(current=>{const ids=new Set([...current.items,...current.pending].map(report=>report.id));return {...current,items:[...current.items,...page.reports.filter(report=>!ids.has(report.id))]};});setCursor(page.nextCursor);}catch(cause){notify(errorMessage(cause));}finally{setLoadingMore(false);}
 };
 const simulate=async()=>{setSimulating(true);try{const data=await api<{reports:Report[]}>('/simulate',{method:'POST',body:'{}'});notify(`${data.reports.length} synthetic reports received. New arrivals wait above the feed.`);await refreshRef.current();}catch(cause){notify(errorMessage(cause));}finally{setSimulating(false);}};
 const visible=feed.items.filter(report=>matchesView(report,view));
 const pendingCount=feed.pending.filter(report=>matchesView(report,view)).length;
 const assessedTotal=counts.critical+counts.high+counts.medium+counts.low;
 const review=selected?<ReviewPanel key={selected.id} report={selected} onAction={async action=>{await act(selected,action);}} onRetry={retry} busy={busyId===selected.id} onClose={()=>setMobileReview(false)} onInspect={id=>void inspect(id)}/>:<div className="review-panel panel-placeholder"><ClipboardCheck aria-hidden="true"/><strong>Your next careful decision.</strong><p>Open a report to see its original source, evidence and review controls.</p></div>;
 return <>
  <a className="skip" href="#feed">Skip to report feed</a>
  <div className="layout">
   <aside className="sidebar" aria-label="Navigation"><div><a className="wordmark" href="/" aria-label="Sahay home">Sahay<i aria-hidden="true"/></a><div className="brand-note">Community signal. Human judgment.</div></div><nav className="nav">{navItems.map(({view:target,label,Icon})=><button type="button" className={`nav-button ${view===target?'active':''}`} key={target} onClick={()=>setView(target)} aria-label={label} aria-current={view===target?'page':undefined}><Icon aria-hidden="true"/><span className="nav-label">{label}</span>{target==='all'&&<span className="badge-count">{assessedTotal}</span>}</button>)}<button type="button" className="nav-button" onClick={()=>setTrust(true)} aria-label="Trust and evaluation"><ShieldCheck aria-hidden="true"/><span className="nav-label">Trust & evaluation</span></button><button type="button" className="nav-button compose" onClick={()=>setComposer('text')} aria-label="Create report"><Plus aria-hidden="true"/><span className="nav-label">Create report</span></button></nav><div className="sidebar-foot"><div className="operator"><div className="avatar">OP</div><div>Review operator<small>Private session</small></div></div><p>Decision support prototype.<br/>Synthetic reports only.<br/>Not an emergency service.</p></div></aside>
   <div className="stage"><header className="topbar"><div><h1>{viewNames[view]}</h1><div className="mobile-brand">Sahay</div><p>Reports from the ground. A clearer next step.</p></div><div className="top-actions"><span className="demo-tag">SYNTHETIC DEMO</span><button type="button" className="small-button" onClick={()=>void simulate()} disabled={simulating}><Play aria-hidden="true"/>{simulating?'Adding…':'Simulate night'}</button><button type="button" className="quiet-link" onClick={()=>setTrust(true)}>How we earn trust ↗</button></div></header>
   <div className="safety-strip"><ShieldCheck aria-hidden="true"/><span><strong>Synthetic decision support</strong> · Human verification required · No dispatch</span></div>
   <main className="workspace"><section className="feed" id="feed" aria-label="Report feed"><div className="feed-heading"><h2>Stay close to what matters.</h2><span>Urgency first · Human judgment always</span></div><div className="lanes" aria-label="Report filters">{([{target:'all',label:'All reports',value:assessedTotal},{target:'critical',label:'Critical',value:counts.critical},{target:'needs_verification',label:'To verify',value:counts.needsVerification},{target:'unassessed',label:'Intake',value:counts.unassessed},{target:'missing_location',label:'Unknown place',Icon:MapPin},{target:'video',label:'Video',Icon:Video}] as const).map(lane=><button type="button" key={lane.target} className={`lane ${view===lane.target?'active':''}`} data-lane={lane.target} aria-pressed={view===lane.target} onClick={()=>setView(lane.target)}><span className="lane-circle"><span className="lane-core">{'value' in lane?lane.value:<lane.Icon aria-hidden="true"/>}</span></span><span>{lane.label}</span></button>)}</div>
    <div className="compose-bar"><div className="avatar"><Plus size={17} aria-hidden="true"/></div><button type="button" className="compose-prompt" onClick={()=>setComposer('text')}>Add a report from the ground…</button><button type="button" className="compose-media" onClick={()=>setComposer('video')} aria-label="Create video report"><Video aria-hidden="true"/>Video</button></div>
    <div className="search-row"><label className="search-box"><Search aria-hidden="true"/><span className="sr">Search reports</span><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search location, report or need…" autoComplete="off"/></label><span className="results">{loading?'Loading…':`${visible.length} in view`}</span></div>
    {(statusError||status&&!status.ai.configured)&&<div className="connection-notice">{statusError?'Service status could not be checked. Reports are shown when the API is reachable.':'AI analysis is not configured. Every source is preserved; operator assessment remains available.'}</div>}
    {view!=='unassessed'&&counts.unassessed>0&&<button type="button" className="arrivals intake-banner" onClick={()=>setView('unassessed')}><Inbox size={14} aria-hidden="true" style={{display:'inline',marginRight:6}}/>{counts.unassessed} unassessed {counts.unassessed===1?'report':'reports'} · Open intake</button>}
    {view==='unassessed'&&<p className="view-caption">New reports wait here without an inferred urgency. You can assess them while analysis is pending.</p>}
    {pendingCount>0&&<button type="button" className="arrivals" onClick={showArrivals}><span className="new-pulse"/>{pendingCount} new {pendingCount===1?'report':'reports'} · Show arrivals <ArrowDown size={12} style={{display:'inline',marginLeft:5}} aria-hidden="true"/></button>}
    {feedError&&<div className="inline-error" role="alert"><AlertCircle aria-hidden="true"/><span>{feedError} <button type="button" onClick={()=>void refreshRef.current()}>Retry</button></span></div>}
    {loading&&!visible.length?<div className="loading-feed"><LoaderCircle className="spin empty-icon" aria-hidden="true"/>Opening your report feed…</div>:visible.length?<div className="posts">{visible.map(report=><ReportCard key={report.id} report={report} selected={report.id===selected?.id} onSelect={select} onSave={save} onNote={openNote} busy={busyId===report.id}/>)}</div>:<div className="empty"><Inbox className="empty-icon" aria-hidden="true"/><strong>{query?'No matching reports.':view==='all'&&counts.unassessed>0?'The next reports are waiting in intake.':'A little quiet, for now.'}</strong><span>{query?'Try another location or a shorter phrase.':view==='all'&&counts.unassessed>0?'Open unassessed intake to make the first human assessment.':'Create a synthetic report or simulate a night of incoming messages.'}</span><br/><button type="button" className="small-button" onClick={()=>view==='all'&&counts.unassessed>0?setView('unassessed'):setComposer('text')}><Plus aria-hidden="true"/>{view==='all'&&counts.unassessed>0?'Open intake':'Add a report'}</button></div>}
    {cursor&&<button type="button" className="small-button load-more" disabled={loadingMore} onClick={()=>void loadMore()}>{loadingMore?'Loading…':'Show more reports'}</button>}
    {!loading&&visible.length>0&&<div className="end">{cursor?`${visible.length} of ${total} reports shown.`:'You’re up to date. New arrivals will wait for your review.'}</div>}
   </section><aside className="review-column" aria-label="Your review desk"><div className="desk-profile"><div className="avatar">OP</div><div><strong>Your review desk</strong><small>Review operator · Private session</small></div><span className={`local ${status&&!status.ai.configured?'status-unconfigured':''}`}>{status?.ai.configured?'KEY CONFIGURED':'MANUAL REVIEW'}</span></div>{!mobileReview&&review}<p className="desk-foot">Source statements, operator assessments, and suggestions stay distinct.<br/><button type="button" className="location-verify-link" onClick={()=>setTrust(true)}>Trust & evaluation ↗</button><br/>Prototype · Synthetic reports · No dispatch</p></aside></main></div>
  </div>
  <nav className="mobilebar" aria-label="Mobile navigation"><button type="button" className={view==='all'?'active':''} onClick={()=>setView('all')}><Home aria-hidden="true"/>Feed</button><button type="button" className={view==='video'?'active':''} onClick={()=>setView('video')}><Video aria-hidden="true"/>Video</button><button type="button" className="new" onClick={()=>setComposer('text')} aria-label="Create a report"><Plus aria-hidden="true"/></button><button type="button" className={view==='saved'?'active':''} onClick={()=>setView('saved')}><Bookmark aria-hidden="true"/>Saved</button><button type="button" onClick={()=>selected?setMobileReview(true):notify('Open a report to begin review.')}><ClipboardCheck aria-hidden="true"/>Review</button></nav>
  {composer&&<Composer initialMode={composer} onClose={()=>setComposer(null)} onCreated={created}/>}
  {trust&&<TrustPanel onClose={()=>setTrust(false)}/>}
  {duplicate&&<DuplicateReview source={duplicate.source} candidateId={duplicate.candidateId} onClose={()=>setDuplicate(null)} onGrouped={reports=>{reports.forEach(applyReport);notify('Possible duplicates grouped by an operator. Both original sources are preserved.');}}/>}
  {mobileReview&&<Modal title="Review selected report" onClose={()=>setMobileReview(false)} className="mobile-review-shell">{review}</Modal>}
  {noteTarget&&<Modal title="Operator note" onClose={()=>setNoteTarget(null)}><form onSubmit={event=>{event.preventDefault();setNoteError(null);void act(noteTarget,{action:'note',version:noteTarget.version,note:note.trim()}).then(()=>setNoteTarget(null)).catch(cause=>setNoteError(errorMessage(cause)));}}><div className="dialog-body"><p>Internal context for this review. The original source stays intact.</p>{noteError&&<div className="inline-error" role="alert">{noteError}</div>}<label className="field">Note<textarea value={note} onChange={event=>setNote(event.target.value)} maxLength={1000}/></label></div><div className="dialog-actions"><button className="secondary" type="button" onClick={()=>setNoteTarget(null)}>Cancel</button><button className="primary" type="submit" disabled={busyId!==null}>Save note</button></div></form></Modal>}
  {toast&&<div className="toast" role="status"><span>{toast}</span><button type="button" onClick={()=>setToast(null)} aria-label="Dismiss notification"><X aria-hidden="true"/></button></div>}
 </>;
}
