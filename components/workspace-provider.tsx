'use client';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useRouter} from 'next/navigation';
import {X} from 'lucide-react';
import type {LanguagePreference} from '../domains/reporting/regions';
import {maskPii, maskStrings} from '../lib/security/pii';
import {canReview} from '../types/domain';
import type {AuditEntry,Incident,MediaAsset,NeedStatus,Profile} from '../types/domain';
import {mergeIncidents,sortIncidents,type IncidentFeed} from '../hooks/incident-feed';
import {useRealtime} from '../hooks/use-realtime';
import {request as apiRequest,ApiError,errorMessage} from '../hooks/api';
import {createClient} from '../lib/supabase/browser';
import {Button} from './ui/button';
import {setDemoRescueTrackingActive} from './rescue-tracking-data';
import type {OperationalStats as WorkspaceStats} from '../hooks/operational-stats';
import {queryParams,type QueueQuery} from '../domains/review/query';
import {AccountAccessContext} from './account-access';
interface WorkspaceValue {queryIds?:string[];connection?:string;lastSyncedAt?:string|null;loadQuery:(query:QueueQuery)=>Promise<void>;getAuditPage:(id:string,cursor?:string|null)=>Promise<import('../types/domain').AuditPage>;profile:Profile;incidents:Incident[];pending:Incident[];loading:boolean;error:string|null;demo:boolean;aiConfigured:boolean|null;busy:boolean;stats:WorkspaceStats|null;nextCursor:string|null;loadOlder:()=>Promise<void>;watchIncident:(id:string|null)=>void;loadFilter:(filter:string)=>Promise<void>;loadIncident:(id:string)=>Promise<Incident>;renameProfile:(name:string)=>Promise<void>;reload:()=>Promise<void>;showArrivals:()=>void;notify:(text:string)=>void;act:(id:string,action:string,changes?:Record<string,unknown>,notes?:string)=>Promise<void>;updateNeed:(id:string,version:number,status:NeedStatus,notes:string)=>Promise<void>;getAudit:(id:string)=>Promise<AuditEntry[]>;linkDuplicate:(id:string,canonicalId:string,notes:string)=>Promise<void>;addDemoReports:(messages:string[],location?:string,languagePreference?:LanguagePreference,files?:File[])=>Incident[];}
const Context=createContext<WorkspaceValue|null>(null);
export const useWorkspace=()=>{const value=useContext(Context);if(!value)throw new Error('Workspace context is unavailable.');return value;};
const canShareDemoLocation=(incident:Incident|undefined)=>incident?.status==='active'&&incident.verificationStatus!=='rejected';
interface WorkspaceSession {generation:number; controller:AbortController}
interface FeedPage {incidents:Incident[];profile:Profile;stats?:WorkspaceStats;nextCursor:string|null}
export function AccountWorkspaceProvider({profile,children,reportsOnly=false}:{profile:Profile;children:ReactNode;reportsOnly?:boolean}) {
 const router=useRouter();
 const active=useRef<WorkspaceSession|null>(null);
 const generation=useRef(0);
 const [session,setSession]=useState<WorkspaceSession|null|undefined>(undefined);
 const [verified,setVerified]=useState<WorkspaceSession|null>(null);
 const close=useCallback(()=>{
   active.current?.controller.abort();
   active.current=null;
   setSession(null);
 },[]);
 useEffect(()=>{
   const {data:{subscription}}=createClient().auth.onAuthStateChange((event,next)=>{
     if (event==='SIGNED_OUT' || next?.user.id!==profile.id) {close();return;}
     if (active.current) return;
     active.current={generation:++generation.current,controller:new AbortController()};
     setSession(active.current);
   });
   return ()=>{subscription.unsubscribe();active.current?.controller.abort();active.current=null;};
 },[profile.id,close]);
 useEffect(()=>{
   if(!reportsOnly||!session)return;
   let live=true;
   void createClient().auth.getUser().then(({data,error})=>{
     if(!live || active.current!==session || session.controller.signal.aborted)return;
     if(error || data.user?.id!==profile.id)close();
     else setVerified(session);
   }).catch(()=>{if(live && active.current===session)close();});
   return()=>{live=false;};
 },[reportsOnly,session,profile.id,close]);
 const rejectSession=useCallback(()=>{if(active.current===session)close();},[session,close]);
 const access=useMemo(()=>session?{signal:session.controller.signal,reject:rejectSession}:null,[session,rejectSession]);
 useEffect(()=>{if(session===null)router.refresh();},[session,router]);
 if (!session || reportsOnly && verified!==session) return <p role="status">Checking your account…</p>;
 return <AccountAccessContext.Provider value={access}><WorkspaceProvider key={session.generation} profile={profile} session={session} rejectAccess={rejectSession} reportsOnly={reportsOnly}>{children}</WorkspaceProvider></AccountAccessContext.Provider>;
}
export function WorkspaceProvider({profile:initialProfile,children,demo=false,reportsOnly=false,initialIncidents=[],session,rejectAccess}:{profile:Profile;children:ReactNode;demo?:boolean;reportsOnly?:boolean;initialIncidents?:Incident[];session?:WorkspaceSession;rejectAccess?:()=>void}){
 const request=useCallback(async <T,>(path:string, init:RequestInit={})=>{
   if (!session) return apiRequest<T>(path,init);
   const signal=init.signal?AbortSignal.any([session.controller.signal,init.signal]):session.controller.signal;
   signal.throwIfAborted();
   try {
     const data=await apiRequest<T>(path,{...init,signal});
     signal.throwIfAborted();
     return data;
   } catch(error) {
     signal.throwIfAborted();
     if (error instanceof ApiError && error.status===401) rejectAccess?.();
     throw error;
   }
 },[session,rejectAccess]);
 const readFeed=useCallback(async (path:string,init:RequestInit={})=>{
   let data:FeedPage;
   try {data=await request<FeedPage>(path,init);} catch(error) {
     if (error instanceof ApiError && error.status===403) rejectAccess?.();
     throw error;
   }
   if (session && (data.profile?.id!==initialProfile.id || data.profile.role!==initialProfile.role)) {
     rejectAccess?.();
     throw new Error('Workspace access changed.');
   }
   return data;
 },[request,session,initialProfile.id,initialProfile.role,rejectAccess]);
 const [profile,setProfile]=useState(initialProfile),[stats,setStats]=useState<WorkspaceStats|null>(null),[nextCursor,setNextCursor]=useState<string|null>(null),firstLoad=useRef(true);
 const [feed,setFeed]=useState<IncidentFeed>({items:sortIncidents(initialIncidents),pending:[],initialized:demo}),[loading,setLoading]=useState(!demo&&!reportsOnly),[error,setError]=useState<string|null>(null),[aiConfigured,setAiConfigured]=useState<boolean|null>(null),[toast,setToast]=useState<string|null>(null),[busy,setBusy]=useState(false),activeFilter=useRef('all');
 const filterGeneration = useRef(0);
 const [queryIds,setQueryIds]=useState<string[]>(initialIncidents.map(i=>i.id));
 const activeQuery=useRef<QueueQuery>({}),[lastSyncedAt,setLastSyncedAt]=useState<string|null>(null),connectionRef=useRef<string|undefined>(undefined),lastCheck=useRef(0),pagingRef=useRef(false);
 const feedRef=useRef(feed),focused=useRef<string|null>(null),busyRef=useRef(false),mounted=useRef(true),inFlight=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),demoAudit=useRef<Record<string,AuditEntry[]>>({});feedRef.current=feed;
 useEffect(()=>{
  if(!demo)return;
  const incidents=feedRef.current.items;
  const byId=new Map(incidents.map(incident=>[incident.id,incident]));
  for(const incident of incidents){
   const canonical=incident.canonicalIncidentId?byId.get(incident.canonicalIncidentId):incident;
   for(const report of incident.reports)setDemoRescueTrackingActive(report.id,canShareDemoLocation(canonical));
  }
 },[demo]);
 const watchIncident=useCallback((id:string|null)=>{focused.current=id;},[]);
 const notify=useCallback((text:string)=>{if(!mounted.current || session?.controller.signal.aborted)return;if(timer.current)clearTimeout(timer.current);setToast(text);timer.current=setTimeout(()=>setToast(null),8000);},[session]);
 const reload=useCallback(async()=>{
  if(demo||reportsOnly||inFlight.current)return;
  inFlight.current=true;const generation=filterGeneration.current,signal=AbortSignal.timeout(30000);
  try{
   const params=queryParams(activeQuery.current),data=await readFeed('/api/incidents'+(params.size?'?'+params:''),{signal});
   const known=new Set(data.incidents.map(i=>i.id)),matching=new Set(known),missing=new Set<string>();
   const older=[...feedRef.current.items,...feedRef.current.pending].filter(i=>!known.has(i.id)&&/^[0-9a-f-]{36}$/i.test(i.id)).map(i=>i.id);
   for(let offset=0;offset<older.length;offset+=100){
    if(generation!==filterGeneration.current)return;
    const batch=older.slice(offset,offset+100),query=queryParams(activeQuery.current);query.set('ids',batch.join(','));
    const page=await readFeed('/api/incidents?'+query,{signal}),visible=new Set(page.incidents.map(i=>i.id));
    for(const id of batch)if(!visible.has(id))missing.add(id);for(const id of visible)matching.add(id);
    data.incidents.push(...page.incidents);
   }
   const outOfQuery=new Set(missing);
   if(focused.current&&!data.incidents.some(i=>i.id===focused.current)){
    try{const detail=await request<{incident:Incident}>(`/api/incidents/${encodeURIComponent(focused.current)}`,{signal});data.incidents.push(detail.incident);missing.delete(detail.incident.id);}
    catch(cause){if(!(cause instanceof ApiError&&cause.status===404))throw cause;missing.add(focused.current);}
   }
   if(mounted.current&&generation===filterGeneration.current){
    setFeed(current=>mergeIncidents({...current,items:current.items.filter(i=>!missing.has(i.id)),pending:current.pending.filter(i=>!missing.has(i.id))},data.incidents));
    setQueryIds(current=>[...new Set([...current.filter(id=>!outOfQuery.has(id)),...matching])]);
    setProfile(data.profile);if(data.stats!==undefined)setStats(data.stats);if(firstLoad.current)setNextCursor(data.nextCursor);firstLoad.current=false;
    setLastSyncedAt(new Date().toISOString());lastCheck.current=Date.now();setError(null);
   }
  }catch(cause){if(mounted.current&&generation===filterGeneration.current)setError(errorMessage(cause));}
  finally{inFlight.current=false;if(mounted.current&&generation===filterGeneration.current)setLoading(false);}
 },[demo,reportsOnly,readFeed,request]);
 useEffect(()=>{mounted.current=true;if(!demo&&!reportsOnly){void reload();void request<{configured:boolean;aiConfigured:boolean}>('/api/config').then(data=>{if(mounted.current)setAiConfigured(data.aiConfigured);}).catch(()=>{});const recover=()=>{if(document.visibilityState!=='hidden')void reload();};const interval=setInterval(()=>{if(document.visibilityState!=='hidden'&&Date.now()-lastCheck.current>=(connectionRef.current==='connected'?60000:15000))void reload();},15000);document.addEventListener('visibilitychange',recover);window.addEventListener('online',recover);return()=>{mounted.current=false;clearInterval(interval);document.removeEventListener('visibilitychange',recover);window.removeEventListener('online',recover);if(timer.current)clearTimeout(timer.current);};}return()=>{mounted.current=false;if(timer.current)clearTimeout(timer.current);};},[demo,reload,reportsOnly,request]);
 const revalidate=useCallback(async(ids?:string[])=>{
  const known=new Set(feedRef.current.items.map(i=>i.id));
  if(!ids?.length||ids.some(id=>!known.has(id))||Boolean(focused.current&&ids.includes(focused.current))){await reload();return;}
  const generation=filterGeneration.current;
  try{for(let offset=0;offset<ids.length;offset+=100){const batch=ids.slice(offset,offset+100),query=queryParams(activeQuery.current);query.set('ids',batch.join(','));const data=await readFeed('/api/incidents?'+query);if(!mounted.current||generation!==filterGeneration.current)return;const visible=new Set(data.incidents.map(i=>i.id));setQueryIds(current=>[...new Set([...current.filter(id=>!batch.includes(id)||visible.has(id)),...visible])]);setFeed(current=>mergeIncidents({...current,items:current.items.filter(i=>!batch.includes(i.id)||visible.has(i.id))},data.incidents));if(data.stats!==undefined)setStats(data.stats);}setLastSyncedAt(new Date().toISOString());setError(null);}catch(cause){if(mounted.current&&generation===filterGeneration.current)setError(errorMessage(cause));}
 },[reload,readFeed]);
 const connection=useRealtime(ids=>void revalidate(ids),!demo&&!reportsOnly);connectionRef.current=connection;
 const loadOlder = async () => {
  if (!nextCursor || demo || pagingRef.current) return;
  pagingRef.current=true;try{
  const generation = filterGeneration.current;
  const search = queryParams(activeQuery.current);search.set('cursor',nextCursor);
  const data = await readFeed('/api/incidents?' + search);
  if (!mounted.current || generation !== filterGeneration.current) return;
  setFeed(current => {
   const known = new Set([...current.items, ...current.pending].map(item => item.id));
   const added = data.incidents.filter(item => !known.has(item.id));
   return {...current, items: sortIncidents([...current.items, ...added])};
  });
  setQueryIds(current=>[...new Set([...current,...data.incidents.map(i=>i.id)])]);
  setNextCursor(data.nextCursor);
  }finally{pagingRef.current=false;}
 };
 const loadQuery = useCallback(async (query:QueueQuery) => {
  if (demo) return;
  const generation = ++filterGeneration.current;
  activeQuery.current=query;
  setNextCursor(null);
  setLoading(true);setError(null);
  let data:FeedPage;try{data=await readFeed('/api/incidents?'+queryParams(query));}catch(cause){if(mounted.current&&generation===filterGeneration.current){setLoading(false);setError(errorMessage(cause));}throw cause;}
  if (!mounted.current || generation !== filterGeneration.current) return;
  setQueryIds(data.incidents.map(i=>i.id));
  setFeed(current=>{const previous=new Map([...current.items,...current.pending].map(item=>[item.id,item]));return {items:data.incidents.map(item=>{const newer=previous.get(item.id);return newer&&newer.version>item.version?newer:item;}),pending:[],initialized:true};});
  if(data.stats!==undefined)setStats(data.stats);
  setNextCursor(data.nextCursor);
  firstLoad.current=false;setLoading(false);setLastSyncedAt(new Date().toISOString());
 }, [demo,readFeed]);
 const loadFilter=useCallback((filter:string)=>loadQuery({filter:filter as QueueQuery['filter']}),[loadQuery]);
 const loadIncident=useCallback(async(id:string)=>{const existing=[...feedRef.current.items,...feedRef.current.pending].find(incident=>incident.id===id);if(demo){if(!existing)throw new Error('Synthetic incident not found.');return existing;}const data=await request<{incident:Incident}>(`/api/incidents/${encodeURIComponent(id)}`);setFeed(current=>{const byId=new Map(current.items.map(incident=>[incident.id,incident]));if(data.incident.id!==id)byId.delete(id);const previous=byId.get(data.incident.id);if(!previous||data.incident.version>=previous.version)byId.set(data.incident.id,data.incident);return {...current,pending:current.pending.filter(incident=>incident.id!==id&&incident.id!==data.incident.id),items:[...byId.values()]};});return data.incident;},[demo,request]);
 const renameProfile=async(displayName:string)=>{if(!demo)await request('/api/profile',{method:'POST',body:JSON.stringify({displayName})});setProfile(current=>({...current,displayName}));notify(demo?'Demo profile updated in this browser only.':'Profile name updated.');};
 const replace=(incident:Incident,clearResponderLocations=false)=>{
  const updates=new Map<string,Incident>();
  if(demo){
   const incidents=[...feedRef.current.items,...feedRef.current.pending];
   const canonical=incident.canonicalIncidentId?incidents.find(item=>item.id===incident.canonicalIncidentId):incident;
   if(canonical&&canonical.id!==incident.id){
    incident={...incident,status:canonical.status,verificationStatus:canonical.verificationStatus};
   }
   for(const report of incident.reports)setDemoRescueTrackingActive(report.id,canShareDemoLocation(canonical),clearResponderLocations);
   for(const linked of incidents.filter(item=>item.canonicalIncidentId===incident.id)){
    for(const report of linked.reports)setDemoRescueTrackingActive(report.id,canShareDemoLocation(canonical));
    if(linked.status!==incident.status||linked.verificationStatus!==incident.verificationStatus){
     updates.set(linked.id,{...linked,status:incident.status,verificationStatus:incident.verificationStatus,
      version:linked.version+1,updatedAt:incident.updatedAt});
    }
   }
  }
  updates.set(incident.id,incident);
  setFeed(current=>({...current,items:current.items.map(item=>updates.get(item.id)??item),pending:current.pending.map(item=>updates.get(item.id)??item)}));
 };
 const recordAudit=(id:string,action:string,notes?:string)=>{demoAudit.current[id]=[...(demoAudit.current[id]??[]),{id:crypto.randomUUID(),incidentId:id,actorId:profile.id,action,notes:notes??null,createdAt:new Date().toISOString()}];};
 const mutate=async(operation:()=>Promise<void>)=>{if(reportsOnly||!canReview(profile.role))throw new Error('Incident review requires an operator.');if(busyRef.current)throw new Error('Another update is being saved.');busyRef.current=true;setBusy(true);try{await operation();}catch(cause){if(cause instanceof ApiError&&cause.status===409){if(focused.current)await loadIncident(focused.current).catch(()=>{});await reload();const text='This record changed. The latest version is loaded; review it before trying again.';notify(text);throw new Error(text);}notify(errorMessage(cause));throw cause;}finally{busyRef.current=false;setBusy(false);}};
 const act=async(id:string,action:string,changes?:Record<string,unknown>,notes?:string)=>mutate(async()=>{
  const incident=[...feedRef.current.items,...feedRef.current.pending].find(item=>item.id===id);if(!incident)throw new Error('Incident not found. Refresh the workspace.');
  if (demo) {
   changes = maskStrings(changes);
   const updatedAt = new Date().toISOString();
   let next = {...incident, version: incident.version + 1, updatedAt};
   if (action === 'edit') {
    const edits = changes?.needs as Array<Pick<Incident['needs'][number], 'domain' | 'title' | 'urgency' | 'explanation'> & {id?: string}> | undefined;
    const needs = new Map(incident.needs.map(need => [need.id, need]));
    for (const edit of edits ?? []) {
     const previous = edit.id ? needs.get(edit.id) : undefined;
     if (edit.id && !previous) throw new Error('This need is no longer available.');
     const id = previous?.id ?? crypto.randomUUID();
     needs.set(id, {
      confidence: null, evidence: [], resolutionNotes: null, status: 'OPEN',
      ...previous, ...edit, id, incidentId: incident.id, version: (previous?.version ?? 0) + 1, updatedAt,
     });
    }
    const placeChanged = changes && 'reportedLocation' in changes && changes.reportedLocation !== incident.reportedLocation;
    next = {...next, ...changes, needs: [...needs.values()], verificationStatus: 'needs_verification',
      ...(placeChanged ? {locationVerified: false, latitude: null, longitude: null} : {})};
    if (next.status === 'resolved' && next.needs.some(need => need.status !== 'RESOLVED')) next.status = 'active';
   } else if (action === 'confirm') {
    next.verificationStatus = 'confirmed';
   } else if (action === 'mark_verification') {
    next.verificationStatus = 'needs_verification';
   } else if (action === 'reject') {
    next.status = 'rejected';
    next.verificationStatus = 'rejected';
   } else if (action === 'reopen') {
    next.status = 'active';
    if (next.verificationStatus === 'rejected') next.verificationStatus = 'needs_verification';
    next.needs = next.needs.map(need => ({...need, status: 'OPEN', resolutionNotes: null, version: need.version + 1, updatedAt}));
   } else if (action === 'verify_location') {
    next = {...next, latitude: Number(changes?.latitude), longitude: Number(changes?.longitude),
      reportedLocation: String(changes?.reportedLocation), locationVerified: true};
   }
   replace(next);
   recordAudit(id, action, notes && maskPii(notes));
  }else{await request(`/api/incidents/${encodeURIComponent(id)}/actions`,{method:'POST',body:JSON.stringify({version:incident.version,action,changes,notes})});await loadIncident(id);await reload();}
  notify(demo?'Synthetic browser state updated. No cloud data changed.':action==='confirm'?'Operator assessment confirmed. No assistance dispatched.':'Operator update recorded. Original sources are preserved.');
 });
 const updateNeed=async(id:string,version:number,status:NeedStatus,notes:string)=>mutate(async()=>{
  if(demo){notes=maskPii(notes);const incident=feedRef.current.items.find(item=>item.needs.some(need=>need.id===id));if(!incident)throw new Error('Need not found.');const current=incident.needs.find(need=>need.id===id)!;if(current.version!==version)throw new ApiError('Need changed',409,'VERSION_CONFLICT');const needs=incident.needs.map(need=>need.id===id?{...need,status,version:need.version+1,resolutionNotes:status==='RESOLVED'?notes:need.resolutionNotes,updatedAt:new Date().toISOString()}:need);replace({...incident,needs,status:needs.length>0&&needs.every(need=>need.status==='RESOLVED')?'resolved':'active',version:incident.version+1,updatedAt:new Date().toISOString()});recordAudit(incident.id,`need_${status.toLowerCase()}`,notes);
  }else{const parent=[...feedRef.current.items,...feedRef.current.pending].find(incident=>incident.needs.some(need=>need.id===id));await request(`/api/needs/${encodeURIComponent(id)}`,{method:'POST',body:JSON.stringify({version,status,...(notes.trim()?{notes}: {})})});if(parent)await loadIncident(parent.id);await reload();}notify(status==='RESOLVED'?'Need resolution recorded. Other needs retain their own status.':'Need status updated independently.');
 });
 const getAudit=async(id:string)=>demo?demoAudit.current[id]??[]:(await request<{entries:AuditEntry[]}>(`/api/incidents/${encodeURIComponent(id)}/audit`)).entries;
 const getAuditPage=async(id:string,cursor?:string|null)=>demo?{entries:demoAudit.current[id]??[],nextCursor:null}:request<import('../types/domain').AuditPage>(`/api/incidents/${encodeURIComponent(id)}/audit${cursor?'?cursor='+encodeURIComponent(cursor):''}`);
 const linkDuplicate=async(id:string,canonicalId:string,notes:string)=>mutate(async()=>{
  const incidents=feedRef.current.items;
  const incident=incidents.find(item=>item.id===id);
  if(!incident)throw new Error('Incident not found.');
  if(demo){
   const canonical=incidents.find(item=>item.id===canonicalId);
   if(!canonical)throw new Error('Canonical incident not found.');
   if(id===canonicalId||incident.canonicalIncidentId||canonical.canonicalIncidentId||incidents.some(item=>item.canonicalIncidentId===id)){
    throw new Error('Choose an unlinked source and a canonical incident.');
   }
   recordAudit(id,'duplicate_linked',notes);
   replace({...incident,canonicalIncidentId:canonicalId,duplicateCandidateIds:incident.duplicateCandidateIds.filter(value=>value!==canonicalId),
    version:incident.version+1,updatedAt:new Date().toISOString()},true);
  }else{
   const linked=await request<{canonical_incident_id:string;status:Incident['status'];verification_status:Incident['verificationStatus'];version:number;updated_at:string}>(`/api/incidents/${encodeURIComponent(id)}/duplicate`,{method:'POST',body:JSON.stringify({version:incident.version,canonicalId,notes})});
   // Linked sources disappear from the queue and their detail resolves to the canonical incident.
   // Keep the acknowledged source version so an older in-flight read cannot make it editable again.
   setFeed(current=>{
    const acknowledge=(item:Incident)=>item.id!==id||item.version>linked.version?item:{...item,
     canonicalIncidentId:linked.canonical_incident_id,status:linked.status,verificationStatus:linked.verification_status,
     version:linked.version,updatedAt:linked.updated_at,
     duplicateCandidateIds:item.duplicateCandidateIds.filter(value=>value!==linked.canonical_incident_id)};
    return {...current,items:current.items.map(acknowledge),pending:current.pending.map(acknowledge)};
   });
   await reload();
  }
  notify('Duplicate relationship recorded. Sources remain intact; people counts are not combined.');
 });
 const previewUrls = useRef(new Set<string>());
 useEffect(() => {
  const urls = previewUrls.current;
  return () => {urls.forEach(url => URL.revokeObjectURL(url)); urls.clear();};
 }, []);
 const addDemoReports = (messages: string[], location?: string, languagePreference?: LanguagePreference, files: File[] = []) => {
  const place = maskPii(location?.trim() ?? '') || null;
  const now = new Date().toISOString();
  const incidents = messages.map((text): Incident => {
   const id = crypto.randomUUID(), reportId = crypto.randomUUID();
   const media = files.map((file): MediaAsset => {
    const playbackUrl = URL.createObjectURL(file);
    previewUrls.current.add(playbackUrl);
    return {id: crypto.randomUUID(), reportId, filename: maskPii(file.name), mime: file.type, bytes: file.size,
     kind: file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'image' : 'audio',
     status: 'ready', durationSeconds: null, playbackUrl, transcript: null, error: null};
   });
   return {id, title: 'New synthetic report · Unassessed', disasterDomain: null, severity: null,
    verificationStatus: 'needs_verification', status: 'active', reportedLocation: place, locationVerified: false,
    latitude: null, longitude: null, affectedPeople: null, injuries: null, confidence: null,
    explanation: 'A human assessment is required for this new synthetic source.', flags: ['synthetic_demo','unassessed'],
    needs: [], reports: [{id: reportId, incidentId: id, ...languagePreference, originalText: maskPii(text),
     reportedLocation: place, createdAt: now, channel: 'simulation', processingStatus: 'failed', language: [],
     normalizedText: null, media, error: 'Demo mode does not call a model. Manual assessment is available.'}],
    suggestions: [], evidence: [], duplicateCandidateIds: [], createdAt: now, updatedAt: now, version: 1};
  });
  setFeed(current => ({...current, items: sortIncidents([...incidents, ...current.items])}));
  notify('Synthetic reports added to this session.');
  return incidents;
 };
 if (session && !reportsOnly && !feed.initialized) return error
   ? <div role="status">Workspace access could not be verified. <Button onClick={()=>void reload()}>Retry</Button></div>
   : <p role="status">Checking workspace access…</p>;
 const value:WorkspaceValue={queryIds,connection,lastSyncedAt,loadQuery,getAuditPage,profile,incidents:feed.items,pending:feed.pending,loading,error,demo,aiConfigured,busy,stats,nextCursor,loadOlder,watchIncident,loadFilter,loadIncident,renameProfile,reload,showArrivals:()=>setFeed(current=>({...current,items:sortIncidents([...current.pending,...current.items]),pending:[]})),notify,act,updateNeed,getAudit,linkDuplicate,addDemoReports};
 return <Context.Provider value={value}>{children}{toast&&<div className="toast-message" role="status"><span>{toast}</span><Button variant="ghost" size="icon" aria-label="Dismiss notification" onClick={()=>setToast(null)}><X aria-hidden="true"/></Button></div>}</Context.Provider>;
}
