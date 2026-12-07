'use client';
import {useEffect,useState} from 'react';
import {FileAudio,ImageIcon,LoaderCircle,Video} from 'lucide-react';
import type {MediaAsset} from '../types/domain';
import {request,errorMessage} from '../hooks/api';
import {Button} from './ui/button';
export function MediaAttachment({asset,demo=false}:{asset:MediaAsset;demo?:boolean}){
 const [url,setUrl]=useState(asset.status==='ready'?asset.playbackUrl:null),[error,setError]=useState<string|null>(null),[attempt,setAttempt]=useState(0);
 useEffect(()=>{if(asset.status!=='ready'||demo||asset.playbackUrl){setUrl(asset.status==='ready'?asset.playbackUrl:null);return;}const controller=new AbortController();void request<{url:string}>(`/api/media/${encodeURIComponent(asset.id)}`,{signal:controller.signal}).then(data=>setUrl(data.url)).catch(cause=>{if(!controller.signal.aborted)setError(errorMessage(cause));});return()=>controller.abort();},[asset.id,asset.status,asset.playbackUrl,demo,attempt]);
 const Icon=asset.kind==='video'?Video:asset.kind==='audio'?FileAudio:ImageIcon;
 return <div className="media-preview">{asset.status==='ready'&&url?asset.kind==='image'?<img src={url} alt={`Source attachment: ${asset.filename}`}/>:asset.kind==='video'?<video controls playsInline preload="metadata" src={url} aria-label="Source video" onError={()=>setError('Playback expired or unavailable. Refresh the private link.')}/>:<audio controls preload="metadata" src={url} aria-label="Source audio" onError={()=>setError('Playback expired or unavailable. Refresh the private link.')}/>:<div className="media-preparing"><Icon aria-hidden="true"/><strong>{asset.status==='rejected'?'Attachment rejected':asset.status==='ready'?'Opening private attachment…':'Preparing private attachment'}</strong><span>{asset.error??'Source validation and processing must finish before playback.'}</span></div>}{error&&<div className="media-preparing"><span>{error}</span><Button variant="outline" size="sm" onClick={()=>{setError(null);setAttempt(value=>value+1);}}>Refresh private link</Button></div>}<div className="media-caption"><span>{asset.filename}</span><span>{asset.durationSeconds===null?'Duration unknown':`${asset.durationSeconds.toFixed(1)}s`} · Private source</span></div>{asset.transcript&&<div className="media-transcript"><strong>Transcript · Requires review</strong><br/>{asset.transcript}</div>}</div>;
}
