'use client';
import dynamic from 'next/dynamic';
import{useEffect,useState}from'react';
import{LoaderCircle,MapPin}from'lucide-react';
import{useWorkspace}from'./workspace-provider';
import{Card}from'./ui/card';
import {Button} from './ui/button';
import{Modal}from'./modal';
import{IncidentDetail}from'./incident-detail';
const LeafletMap=dynamic(()=>import('./incident-map'),{ssr:false,loading:()=> <div className="loading-state"><LoaderCircle className="spin"/>Opening verified-location map…</div>});
export function MapPage(){
 const workspace=useWorkspace(),[selectedId,setSelectedId]=useState<string|null>(null),[paging,setPaging]=useState(false);
 const verified=workspace.incidents.filter(i=>i.status==='active'&&!i.canonicalIncidentId&&i.locationVerified&&i.latitude!==null&&i.longitude!==null&&Number.isFinite(i.latitude)&&Number.isFinite(i.longitude)),selected=workspace.incidents.find(i=>i.id===selectedId);
 useEffect(()=>{if(!workspace.demo)void workspace.loadQuery({status:'active',verified:true}).catch(cause=>workspace.notify(String(cause)));},[workspace.demo,workspace.loadQuery]);
 useEffect(()=>{workspace.watchIncident(selectedId);return()=>workspace.watchIncident(null);},[selectedId,workspace.watchIncident]);
 function select(id:string){setSelectedId(id);void workspace.loadIncident(id).catch(cause=>workspace.notify(String(cause)));}
 async function more(){setPaging(true);try{await workspace.loadOlder();}catch(cause){workspace.notify(String(cause));}finally{setPaging(false);}}
 return <><div className="page-heading"><div><div className="eyebrow">A PLACE, WITH EVIDENCE</div><h1>Only verified coordinates.</h1><p>Reported places remain visible in the feed. An operator verifies a coordinate before it appears here.</p></div></div>{workspace.error&&<p role="alert" className="error-notice">{workspace.error}<Button variant="outline" onClick={()=>void workspace.reload()}>Retry</Button></p>}
 <div className="map-layout"><div className="map-canvas" style={{position:'relative'}}>{verified.length?<LeafletMap incidents={verified} onSelect={select}/>:<div className="empty-state" style={{height:'100%',border:0,display:'flex',flexDirection:'column',justifyContent:'center'}}><MapPin aria-hidden="true"/><strong>{workspace.loading?'Loading verified coordinates…':workspace.error?'Verified coordinates could not be loaded.':'No verified coordinates in this query.'}</strong><p>Unknown locations are never plotted or guessed.</p></div>}</div><Card className="map-side"><h3>{verified.length} verified locations loaded</h3><p role="status">{workspace.error?'Map completeness is unavailable until a refresh succeeds.':workspace.loading?'Checking locations…':workspace.nextCursor?'More verified locations are available. Load the next page to include them.':'All matching verified locations loaded.'}</p>{workspace.nextCursor&&<Button variant="outline" disabled={paging} onClick={()=>void more()}>{paging?'Loading…':'Load more verified locations'}</Button>}{verified.map(i=><button type="button" className="map-list-item" key={i.id} onClick={()=>select(i.id)}><strong>{i.title}</strong><small>{i.reportedLocation??'Verified place'} · {i.latitude!.toFixed(4)}, {i.longitude!.toFixed(4)}</small></button>)}<p className="detail-note">Map tiles use OpenStreetMap. Only loaded, verified incident coordinates are plotted. Unverified incidents remain in the feed.</p></Card></div>
 {selected&&<Modal title="Review mapped incident" onClose={()=>setSelectedId(null)}><IncidentDetail privateSources incident={selected} profile={workspace.profile} demo={workspace.demo} busy={workspace.busy} onAction={(action,changes,notes)=>workspace.act(selected.id,action,changes,notes)} onNeed={workspace.updateNeed} onAudit={()=>workspace.getAudit(selected.id)} onAuditPage={cursor=>workspace.getAuditPage(selected.id,cursor)}/></Modal>}</>;
}
