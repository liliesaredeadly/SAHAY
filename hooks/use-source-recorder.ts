'use client';
import{useEffect,useRef,useState}from'react';
import{validateMedia}from'./media-validation';
export function useSourceRecorder(onRecorded:(file:File)=>void){
 const [recording,setRecording]=useState(false),[pending,setPending]=useState(false),[stream,setStream]=useState<MediaStream|null>(null),[seconds,setSeconds]=useState(0),[error,setError]=useState<string|null>(null);
 const tracks=useRef<MediaStream|null>(null),recorder=useRef<MediaRecorder|null>(null),active=useRef(true),revision=useRef(0),clock=useRef<ReturnType<typeof setInterval>|null>(null),stopTimer=useRef<ReturnType<typeof setTimeout>|null>(null),started=useRef(0),callback=useRef(onRecorded);callback.current=onRecorded;
 const clear=()=>{if(clock.current)clearInterval(clock.current);if(stopTimer.current)clearTimeout(stopTimer.current);clock.current=null;stopTimer.current=null;};
 const stopTracks=()=>{tracks.current?.getTracks().forEach(track=>track.stop());tracks.current=null;};
 const stop=()=>{clear();if(recorder.current?.state==='recording')recorder.current.stop();stopTracks();};
 useEffect(()=>{active.current=true;return()=>{active.current=false;revision.current++;clear();if(recorder.current){recorder.current.onstop=null;if(recorder.current.state!=='inactive')recorder.current.stop();}stopTracks();};},[]);
 const start=async(kind:'video'|'audio',includeAudio=false)=>{
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){setError('Recording is unavailable in this browser. Choose a file instead.');return;}
  const token=++revision.current;setPending(true);setError(null);
  try{const source=await navigator.mediaDevices.getUserMedia({video:kind==='video'?{width:{ideal:1280},height:{ideal:720}}:false,audio:kind==='audio'||includeAudio});if(!active.current||token!==revision.current){source.getTracks().forEach(track=>track.stop());return;}tracks.current=source;
   const options=(kind==='video'?['video/webm;codecs=vp8,opus','video/webm','video/mp4']:['audio/webm;codecs=opus','audio/webm','audio/mp4']).find(mime=>MediaRecorder.isTypeSupported(mime));
   const recordingInstance=new MediaRecorder(source,options?{mimeType:options}:undefined);recorder.current=recordingInstance;const chunks:BlobPart[]=[];let bytes=0,tooLarge=false;
   recordingInstance.ondataavailable=event=>{if(event.data.size){bytes+=event.data.size;if(bytes>25*1024*1024){tooLarge=true;stop();}else chunks.push(event.data);}};
   recordingInstance.onerror=()=>{stop();if(active.current)setError('Recording could not finish. Choose a file or try recording again.');};
   recordingInstance.onstop=()=>{clear();stopTracks();recorder.current=null;if(!active.current)return;setRecording(false);setStream(null);if(tooLarge){setError('The recording exceeded 25 MiB. Try a shorter source.');return;}const duration=(performance.now()-started.current)/1000;if(!chunks.length){setError('No recording was captured. Please try again.');return;}const mime=recordingInstance.mimeType.split(';')[0]||(kind==='video'?'video/webm':'audio/webm');const file=new File(chunks,`synthetic-${kind}-${Date.now()}.${mime.includes('mp4')?'mp4':'webm'}`,{type:mime});const invalid=validateMedia(file,duration);if(invalid)setError(invalid);else callback.current(file);};
   setStream(source);setRecording(true);setSeconds(0);started.current=performance.now();recordingInstance.start(250);clock.current=setInterval(()=>setSeconds(Math.floor((performance.now()-started.current)/1000)),200);stopTimer.current=setTimeout(stop,kind==='video'?29_000:59_000);
  }catch{stopTracks();if(active.current)setError('Access could not start. Check browser permissions or choose a file instead.');}finally{if(active.current)setPending(false);}
 };
 return{recording,pending,stream,seconds,error,start,stop};
}
