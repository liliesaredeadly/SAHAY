'use client';

import {useEffect,useRef,useState} from 'react';
import {request,errorMessage} from '../hooks/api';
import {useAccountAccess} from './account-access';
import {useWorkspace} from './workspace-provider';

interface PrivateSource {available:boolean;reason?:string;text?:string;reportedLocation?:string|null;capturedAt?:string;attachments?:Array<{id:string;filename:string;kind:string;mime:string;bytes:number}>;}

export function PrivateReportSource({reportId}:{reportId:string}) {
  const {demo,profile}=useWorkspace();
  const access=useAccountAccess();
  const scope=profile.id+':'+profile.role+':'+reportId;
  const [saved,setSource]=useState<{scope:string;data:PrivateSource}|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  const source=saved?.scope===scope?saved.data:null;
  const current=useRef<AbortController|null>(null);
  useEffect(()=>{
    setSource(null);setError('');setLoading(false);
    const clear=()=>{current.current?.abort();setSource(null);setError('');setLoading(false);};
    access?.signal.addEventListener('abort',clear,{once:true});
    return()=>{current.current?.abort();access?.signal.removeEventListener('abort',clear);};
  },[access,reportId,profile.id,profile.role]);
  if(demo||profile.role==='field_viewer')return null;
  async function open(){
    current.current?.abort();const controller=new AbortController();current.current=controller;
    const signal=access?AbortSignal.any([controller.signal,access.signal]):controller.signal;
    setLoading(true);setError('');
    try {
      const data=await request<PrivateSource>('/api/reports/'+encodeURIComponent(reportId)+'/source',{method:'POST',body:'{}',signal});
      if(!signal.aborted)setSource({scope,data});
    } catch(cause){if(!signal.aborted)setError(errorMessage(cause));}
    finally {if(!signal.aborted)setLoading(false);}
  }
  return <div className="private-source">
    {source?<>
      <button type="button" onClick={()=>{current.current?.abort();setSource(null);}}>Close private original</button>
      {source.available?<div>
        <p>Private original · Access recorded. Keep personal details within the authorized review.</p>
        <pre dir="auto" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{source.text}</pre>
        {source.reportedLocation!==null&&source.reportedLocation!==undefined&&<><strong>Original reported place</strong><pre dir="auto" style={{whiteSpace:'pre-wrap'}}>{source.reportedLocation}</pre></>}
        {!!source.attachments?.length&&<ul>{source.attachments.map(item=><li key={item.id}>{item.filename} · {item.kind} · {item.bytes.toLocaleString()} bytes</li>)}</ul>}
      </div>:<p role="status">{source.reason}</p>}
    </>:<button type="button" disabled={loading} onClick={()=>void open()}>{loading?'Opening private original…':'View private original'}</button>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
