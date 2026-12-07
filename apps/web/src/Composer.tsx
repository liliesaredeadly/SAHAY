import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Camera, FileText, Layers, LoaderCircle, Square, Upload, Video } from 'lucide-react';
import type { Report } from '../../../packages/core/src/types';
import { api, errorMessage, submitText, uploadVideo } from './api';
import { Modal } from './Modal';

const MAX_BYTES=25*1024*1024,MAX_SECONDS=30;
type Mode='text'|'video'|'bulk';
export function Composer({initialMode,onClose,onCreated}:{initialMode:Mode;onClose:()=>void;onCreated:(reports:Report[])=>void}) {
 const [mode,setMode]=useState<Mode>(initialMode),[message,setMessage]=useState(''),[location,setLocation]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[progress,setProgress]=useState(0);
 const [clip,setClip]=useState<File|null>(null),[preview,setPreview]=useState<string|null>(null),[duration,setDuration]=useState<number|null>(null),[metadataReady,setMetadataReady]=useState(false);
 const [audio,setAudio]=useState(false),[recording,setRecording]=useState(false),[permissionPending,setPermissionPending]=useState(false),[seconds,setSeconds]=useState(0),[liveStream,setLiveStream]=useState<MediaStream|null>(null);
 const fileId=useId(),video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null),recorder=useRef<MediaRecorder|null>(null),clock=useRef<ReturnType<typeof setInterval>|null>(null),stopTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const uploadController=useRef<AbortController|null>(null),mounted=useRef(true),permissionRevision=useRef(0),started=useRef(0);
 const lastIntake=useRef<{signature:string;key:string}|null>(null);
 const clearTimers=()=>{if(clock.current)clearInterval(clock.current);if(stopTimer.current)clearTimeout(stopTimer.current);clock.current=null;stopTimer.current=null;};
 const stopTracks=()=>{stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;};
 useEffect(()=>{
  mounted.current=true;
  return ()=>{mounted.current=false;permissionRevision.current++;clearTimers();if(recorder.current){recorder.current.onstop=null;if(recorder.current.state!=='inactive')recorder.current.stop();}stopTracks();uploadController.current?.abort();};
 },[]);
 useEffect(()=>{
  if(!clip){setPreview(null);return;}
  const url=URL.createObjectURL(clip);setPreview(url);return ()=>URL.revokeObjectURL(url);
 },[clip]);
 useEffect(()=>{
  if(!video.current||!liveStream)return;
  video.current.srcObject=liveStream;void video.current.play().catch(()=>{});
  return ()=>{if(video.current)video.current.srcObject=null;};
 },[liveStream]);
 const chooseFile=(file:File)=>{
  setError(null);setClip(null);setMetadataReady(false);setDuration(null);setProgress(0);
  if(file.size>MAX_BYTES){setError('This video exceeds 25 MiB. Choose a smaller file.');return;}
  if(!file.size){setError('This file is empty. Choose a video with recorded content.');return;}
  if(!['video/mp4','video/webm','video/ogg'].includes(file.type)&&!(file.type===''&&/\.(mp4|webm|ogv|ogg)$/i.test(file.name))){setError('Choose an MP4, WebM or Ogg video.');return;}
  setClip(file);
 };
 const finishRecording=()=>{clearTimers();if(recorder.current&&recorder.current.state!=='inactive')recorder.current.stop();stopTracks();};
 const record=async()=>{
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){setError('Camera recording is unavailable in this browser. Choose a video file instead.');return;}
  setError(null);setPermissionPending(true);const revision=++permissionRevision.current;
  try{
   const camera=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720}},audio});
   if(!mounted.current||revision!==permissionRevision.current){camera.getTracks().forEach(track=>track.stop());return;}
   stream.current=camera;
   const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(type=>MediaRecorder.isTypeSupported(type));
   const active=new MediaRecorder(camera,mime?{mimeType:mime}:undefined);recorder.current=active;
   const chunks:BlobPart[]=[];let bytes=0,tooLarge=false;
   active.ondataavailable=event=>{if(event.data.size){bytes+=event.data.size;if(bytes>MAX_BYTES){tooLarge=true;finishRecording();}else chunks.push(event.data);}};
   active.onerror=()=>{finishRecording();if(mounted.current)setError('The camera could not finish recording. Try again or choose a file.');};
   active.onstop=()=>{
    clearTimers();stopTracks();recorder.current=null;if(!mounted.current)return;
    setRecording(false);setLiveStream(null);setPermissionPending(false);
    const elapsed=(performance.now()-started.current)/1000;
    if(tooLarge){setError('The recording exceeded 25 MiB. Try a shorter clip.');return;}
    if(elapsed>MAX_SECONDS){setError('The recording exceeded 30 seconds. Try a shorter clip.');return;}
    if(!chunks.length){setError('No video was recorded. Try again or choose a file.');return;}
    const type=active.mimeType||'video/webm';
    const file=new File(chunks,`synthetic-clip-${Date.now()}.${type.includes('mp4')?'mp4':'webm'}`,{type:type.split(';')[0]});
    setClip(file);setDuration(elapsed);setMetadataReady(true);
   };
   setClip(null);setPreview(null);setLiveStream(camera);setRecording(true);setSeconds(0);started.current=performance.now();
   active.start(250);clock.current=setInterval(()=>setSeconds(Math.floor((performance.now()-started.current)/1000)),200);stopTimer.current=setTimeout(finishRecording,29_000);
  }catch{stopTracks();if(mounted.current)setError('Camera access could not start. Check browser permissions or choose a video file.');}
  finally{if(mounted.current)setPermissionPending(false);}
 };
 const changeMode=(next:Mode)=>{if(recording||permissionPending||busy)return;setMode(next);setError(null);};
 const messages=message.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const bulkValid=messages.length>0&&messages.length<=100&&messages.every(line=>line.length<=2000);
 const submit=async(event:FormEvent)=>{
  event.preventDefault();setError(null);setBusy(true);
  try{
   let reports:Report[];
   if(mode==='video'){
    if(!clip||!metadataReady||recording)return;
    setProgress(0);const controller=new AbortController();uploadController.current=controller;
    const report=await uploadVideo({file:clip,caption:message.trim(),reportedLocation:location.trim()},setProgress,controller.signal);reports=[report];
   }else if(mode==='bulk'){
    if(!bulkValid)return;
    const data=await api<{reports:Report[]}>('/reports/bulk',{method:'POST',body:JSON.stringify({messages})});reports=data.reports;
   }else{
    if(!message.trim())return;
    const signature=JSON.stringify({message:message.trim(),reportedLocation:location.trim()||null});
    if(lastIntake.current?.signature!==signature)lastIntake.current={signature,key:crypto.randomUUID()};
    const report=await submitText({message:message.trim(),reportedLocation:location.trim()||null,idempotencyKey:lastIntake.current.key});reports=[report];
   }
   if(mounted.current){onCreated(reports);onClose();}
  }catch(cause){if(mounted.current&&!(cause instanceof DOMException&&cause.name==='AbortError'))setError(errorMessage(cause));}
  finally{if(mounted.current)setBusy(false);}
 };
 const title=mode==='video'?'New video report':mode==='bulk'?'Add reports together':'A report from the ground';
 const canSubmit=mode==='video'?Boolean(clip&&metadataReady&&!recording&&!permissionPending):mode==='bulk'?bulkValid:Boolean(message.trim());
 return <Modal title={title} onClose={onClose} wide={mode==='video'}>
  <form onSubmit={event=>void submit(event)}>
   <div className="dialog-body">
    <p>Synthetic reports only. Submitted sources are kept privately in this session for human review.</p>
    <div className="composer-tabs" aria-label="Report type">{([{value:'text',label:'Text report',Icon:FileText},{value:'video',label:'Upload / record',Icon:Video},{value:'bulk',label:'Bulk intake',Icon:Layers}] as const).map(({value,label,Icon})=><button type="button" key={value} className={mode===value?'active':''} aria-pressed={mode===value} onClick={()=>changeMode(value)} disabled={busy||recording||permissionPending}><Icon aria-hidden="true"/>{label}</button>)}</div>
    {error&&<div className="inline-error" role="alert"><AlertCircle aria-hidden="true"/>{error}</div>}
    {mode==='video'&&<>
     <input id={fileId} className="sr-file" type="file" accept="video/mp4,video/webm,video/ogg,.mp4,.webm,.ogv,.ogg" aria-label="Choose video" disabled={busy||recording||permissionPending} onChange={event=>{const file=event.target.files?.[0];if(file)chooseFile(file);event.target.value='';}}/>
     <div className="file-actions"><button type="button" disabled={busy||recording||permissionPending} onClick={()=>document.getElementById(fileId)?.click()}><Upload aria-hidden="true"/>Choose file</button>{recording?<button className="stop-record" type="button" onClick={finishRecording}><Square aria-hidden="true"/>Stop recording</button>:<button type="button" disabled={busy||permissionPending} onClick={()=>void record()}><Camera aria-hidden="true"/>{permissionPending?'Opening camera…':'Record clip'}</button>}</div>
     <label className="audio-toggle"><input type="checkbox" checked={audio} disabled={busy||recording||permissionPending} onChange={event=>setAudio(event.target.checked)}/>Include microphone audio when recording</label>
     {(clip||recording)&&<video key={recording?'camera':'preview'} ref={video} className="video-preview" aria-label="Video preview" controls={!recording} muted={recording} playsInline src={recording?undefined:preview??undefined} preload="metadata" onLoadedMetadata={event=>{
      if(recording)return;const value=event.currentTarget.duration;
      if(Number.isFinite(value)&&value>MAX_SECONDS){setError('This video exceeds 30 seconds. Choose a shorter clip.');setMetadataReady(false);return;}
      if(Number.isFinite(value))setDuration(value);setMetadataReady(true);
     }} onError={()=>{if(!recording){setError('This video could not be previewed. Choose a readable MP4, WebM or Ogg file.');setMetadataReady(false);}}}/>}
     {!clip&&!recording&&<div className="video-placeholder"><Video aria-hidden="true"/><strong>A small clip. A clearer picture.</strong><small>MP4, WebM or Ogg · Up to 25 MiB · Up to 30 seconds</small><small>Camera access begins only when you choose Record clip.</small></div>}
     {recording&&<div className="record-clock" role="status">Recording · 00:{String(seconds).padStart(2,'0')} / 00:30 · {audio?'Microphone on':'Microphone off'}</div>}
     {clip&&<p className="video-file-meta">{clip.name} · {(clip.size/1024/1024).toFixed(1)} MiB · {duration===null?'Reading duration…':`${duration.toFixed(1)} seconds`}</p>}
     {busy&&<><progress className="video-progress" value={progress} max="100" aria-label="Video upload progress"/><p className="video-progress-label" role="status">{progress===100?'Upload received. Waiting for server acknowledgment…':`Uploading video · ${progress}%`}</p></>}
    </>}
    <label className="field">{mode==='bulk'?'One report per line':mode==='video'?'Caption · optional':'What is happening?'}<textarea value={message} onChange={event=>setMessage(event.target.value)} maxLength={mode==='bulk'?200_000:2000} required={mode!=='video'} disabled={busy} placeholder={mode==='bulk'?'One synthetic message on each line, in Hindi, Bengali or English…':mode==='video'?'Describe what the source is reporting…':'Write a fictional message in Hindi, Bengali or English…'}/></label>
    {mode==='bulk'?<div className="count-hint"><span>Up to 100 reports · 2,000 characters each</span><span>{messages.length} reports</span></div>:<label className="field">Reported location · optional<input value={location} onChange={event=>setLocation(event.target.value)} maxLength={160} disabled={busy} placeholder="Leave blank if unknown"/><small>A place you enter is reported, not verified.</small></label>}
    {mode==='bulk'&&(messages.length>100||messages.some(line=>line.length>2000))&&<div className="inline-error" role="alert">Use at most 100 reports, each no longer than 2,000 characters.</div>}
    <p className="notice-caption">New reports enter unassessed intake. Analysis runs after intake; missing facts remain Unknown. Human review is always required.</p>
    {mode==='video'&&<p className="notice-caption">The server validates and prepares video before private playback. Video observations require human review.</p>}
   </div>
   <div className="dialog-actions"><button className="secondary" type="button" onClick={onClose}>{busy?'Cancel upload':'Cancel'}</button><button className="primary" type="submit" disabled={busy||!canSubmit}>{busy&&<LoaderCircle className="spin submit-spinner" aria-hidden="true"/>}{busy?'Adding report…':mode==='video'?'Add video report':mode==='bulk'?'Add reports':'Add report'}</button></div>
  </form>
 </Modal>;
}
