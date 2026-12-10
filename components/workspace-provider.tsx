'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {X} from 'lucide-react';
import type {LanguagePreference} from '../domains/reporting/regions';
import {maskPii, maskStrings} from '../lib/security/pii';
import {canReview} from '../types/domain';
import type {AuditEntry,Incident,MediaAsset,NeedStatus,Profile} from '../types/domain';
import {mergeIncidents,sortIncidents,type IncidentFeed} from '../hooks/incident-feed';
import {useRealtime} from '../hooks/use-realtime';
import {request,ApiError,errorMessage} from '../hooks/api';
import {Button} from './ui/button';
import type {OperationalStats as WorkspaceStats} from '../hooks/operational-stats';
interface WorkspaceValue {profile:Profile;incidents:Incident[];pending:Incident[];loading:boolean;error:string|null;demo:boolean;aiConfigured:boolean|null;busy:boolean;stats:WorkspaceStats|null;nextCursor:string|null;loadOlder:()=>Promise<void>;watchIncident:(id:string|null)=>void;loadFilter:(filter:string)=>Promise<void>;loadIncident:(id:string)=>Promise<Incident>;renameProfile:(name:string)=>Promise<void>;reload:()=>Promise<void>;showArrivals:()=>void;notify:(text:string)=>void;act:(id:string,action:string,changes?:Record<string,unknown>,notes?:string)=>Promise<void>;updateNeed:(id:string,version:number,status:NeedStatus,notes:string)=>Promise<void>;getAudit:(id:string)=>Promise<AuditEntry[]>;linkDuplicate:(id:string,canonicalId:string,notes:string)=>Promise<void>;addDemoReports:(messages:string[],location?:string,languagePreference?:LanguagePreference,files?:File[])=>Incident[];}
const Context=createContext<WorkspaceValue|null>(null);
export const useWorkspace=()=>{const value=useContext(Context);if(!value)throw new Error('Workspace context is unavailable.');return value;};
export function WorkspaceProvider({profile:initialProfile,children,demo=false,reportsOnly=false,initialIncidents=[]}:{profile:Profile;children:ReactNode;demo?:boolean;reportsOnly?:boolean;initialIncidents?:Incident[]}){
 const [profile,setProfile]=useState(initialProfile),[stats,setStats]=useState<WorkspaceStats|null>(null),[nextCursor,setNextCursor]=useState<string|null>(null),firstLoad=useRef(true);
 const [feed,setFeed]=useState<IncidentFeed>({items:sortIncidents(initialIncidents),pending:[],initialized:demo}),[loading,setLoading]=useState(!demo&&!reportsOnly),[error,setError]=useState<string|null>(null),[aiConfigured,setAiConfigured]=useState<boolean|null>(null),[toast,setToast]=useState<string|null>(null),[busy,setBusy]=useState(false),activeFilter=useRef('all');
 const filterGeneration = useRef(0);
 const feedRef=useRef(feed),focused=useRef<string|null>(null),busyRef=useRef(false),mounted=useRef(true),inFlight=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),demoAudit=useRef<Record<string,AuditEntry[]>>({});feedRef.current=feed;
 const watchIncident=useCallback((id:string|null)=>{focused.current=id;},[]);
 const notify=useCallback((text:string)=>{if(timer.current)clearTimeout(timer.current);setToast(text);timer.current=setTimeout(()=>setToast(null),8000);},[]);
 const reload=useCallback(async()=>{if(demo||reportsOnly||inFlight.current)return;inFlight.current=true;try{const data=await request<{incidents:Incident[];profile:Profile;stats:WorkspaceStats;nextCursor:string|null}>('/api/incidents');if(focused.current&&!data.incidents.some(incident=>incident.id===focused.current)){const detail=await request<{incident:Incident}>(`/api/incidents/${encodeURIComponent(focused.current)}`);data.incidents.push(detail.incident);}if(mounted.current){setFeed(current=>mergeIncidents(current,data.incidents));setProfile(data.profile);setStats(data.stats);if(firstLoad.current && filterGeneration.current === 0)setNextCursor(data.nextCursor);firstLoad.current=false;setError(null);}}catch(cause){if(mounted.current)setError(errorMessage(cause));}finally{inFlight.current=false;if(mounted.current)setLoading(false);}},[demo,reportsOnly]);
 useEffect(()=>{mounted.current=true;if(!demo&&!reportsOnly){void reload();void request<{configured:boolean;aiConfigured:boolean}>('/api/config').then(data=>{if(mounted.current)setAiConfigured(data.aiConfigured);}).catch(()=>{});const interval=setInterval(()=>{if(document.visibilityState!=='hidden')void reload();},12000);return()=>{mounted.current=false;clearInterval(interval);if(timer.current)clearTimeout(timer.current);};}return()=>{mounted.current=false;if(timer.current)clearTimeout(timer.current);};},[demo,reload,reportsOnly]);
 useRealtime(()=>void reload(),!demo&&!reportsOnly);
 const loadOlder = async () => {
  if (!nextCursor || demo) return;
  const generation = filterGeneration.current;
  const search = new URLSearchParams({filter: activeFilter.current, cursor: nextCursor});
  const data = await request<{incidents: Incident[]; nextCursor: string | null}>('/api/incidents?' + search);
  if (!mounted.current || generation !== filterGeneration.current) return;
  setFeed(current => {
   const known = new Set([...current.items, ...current.pending].map(item => item.id));
   const added = data.incidents.filter(item => !known.has(item.id));
   return {...current, items: sortIncidents([...current.items, ...added])};
  });
  setNextCursor(data.nextCursor);
 };
 const loadFilter = useCallback(async (filter: string) => {
  if (demo) return;
  const generation = ++filterGeneration.current;
  activeFilter.current = filter;
  setNextCursor(null);
  const data = await request<{incidents: Incident[]; stats: WorkspaceStats; nextCursor: string | null}>(
   '/api/incidents?filter=' + encodeURIComponent(filter)
  );
  if (!mounted.current || generation !== filterGeneration.current) return;
  setFeed(current => {
   const rows = new Map(current.items.map(item => [item.id, item]));
   const pageIds = new Set(data.incidents.map(item => item.id));
   for (const item of [...current.pending.filter(item => pageIds.has(item.id)), ...data.incidents]) {
    const previous = rows.get(item.id);
    if (!previous || item.version >= previous.version) rows.set(item.id, item);
   }
   return {...current, items: sortIncidents([...rows.values()]), pending: current.pending.filter(item => !pageIds.has(item.id))};
  });
  setStats(data.stats);
  setNextCursor(data.nextCursor);
 }, [demo]);
 const loadIncident=useCallback(async(id:string)=>{const existing=[...feedRef.current.items,...feedRef.current.pending].find(incident=>incident.id===id);if(demo){if(!existing)throw new Error('Synthetic incident not found.');return existing;}const data=await request<{incident:Incident}>(`/api/incidents/${encodeURIComponent(id)}`);setFeed(current=>{const byId=new Map(current.items.map(incident=>[incident.id,incident]));if(data.incident.id!==id)byId.delete(id);const previous=byId.get(data.incident.id);if(!previous||data.incident.version>=previous.version)byId.set(data.incident.id,data.incident);return {...current,pending:current.pending.filter(incident=>incident.id!==id&&incident.id!==data.incident.id),items:[...byId.values()]};});return data.incident;},[demo]);
 const renameProfile=async(displayName:string)=>{if(!demo)await request('/api/profile',{method:'POST',body:JSON.stringify({displayName})});setProfile(current=>({...current,displayName}));notify(demo?'Demo profile updated in this browser only.':'Profile name updated.');};
 const replace=(incident:Incident)=>setFeed(current=>({...current,items:current.items.map(item=>item.id===incident.id?incident:item),pending:current.pending.map(item=>item.id===incident.id?incident:item)}));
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
 const linkDuplicate=async(id:string,canonicalId:string,notes:string)=>mutate(async()=>{const incident=feedRef.current.items.find(item=>item.id===id);if(!incident)throw new Error('Incident not found.');if(demo){recordAudit(id,'duplicate_linked',notes);replace({...incident,duplicateCandidateIds:incident.duplicateCandidateIds.filter(value=>value!==canonicalId),version:incident.version+1});}else{await request(`/api/incidents/${encodeURIComponent(id)}/duplicate`,{method:'POST',body:JSON.stringify({version:incident.version,canonicalId,notes})});await reload();}notify('Duplicate relationship recorded. Sources remain intact; people counts are not combined.');});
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
 const value:WorkspaceValue={profile,incidents:feed.items,pending:feed.pending,loading,error,demo,aiConfigured,busy,stats,nextCursor,loadOlder,watchIncident,loadFilter,loadIncident,renameProfile,reload,showArrivals:()=>setFeed(current=>({...current,items:sortIncidents([...current.pending,...current.items]),pending:[]})),notify,act,updateNeed,getAudit,linkDuplicate,addDemoReports};
 return <Context.Provider value={value}>{children}{toast&&<div className="toast-message" role="status"><span>{toast}</span><Button variant="ghost" size="icon" aria-label="Dismiss notification" onClick={()=>setToast(null)}><X aria-hidden="true"/></Button></div>}</Context.Provider>;
}
