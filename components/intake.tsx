'use client';
import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import Link from 'next/link';
import {Camera,Check,FileAudio,FileText,ImagePlus,Layers,LoaderCircle,Mic,Square,Upload,Video} from 'lucide-react';
import {canReview} from '../types/domain';
import {uploadAttachment} from '../domains/media/uploads';
import {request,errorMessage} from '../hooks/api';
import {validateMedia} from '../hooks/media-validation';
import {useSourceRecorder} from '../hooks/use-source-recorder';
import {useWorkspace} from './workspace-provider';
import {TranslationFields} from './report-languages';
import {IncidentPin} from './incident-pin';
import {useCitizenOutbox} from './citizen-outbox';
import type {LanguagePreference} from '../domains/reporting/regions';
import {MAX_BULK_REPORTS, MAX_REPORT_CHARACTERS} from '../domains/reporting/limits';
import {serializeBulkRequest} from '../domains/reporting/bulk-payload';
import {Button} from './ui/button';
import {Card} from './ui/card';
import {Input} from './ui/input';
interface IntakeProps {
 onComplete?: () => void;
 initialMode?: 'text' | 'bulk' | 'media';
 citizen?: boolean;
 onDemoSubmitted?: (reportIds: string[]) => void;
}
export function Intake({onComplete,initialMode='text',citizen=false,onDemoSubmitted}:IntakeProps){
 const workspace=useWorkspace(),{demo,profile}=workspace;
 const outbox=useCitizenOutbox();
 const [mode,setMode]=useState<'text'|'bulk'|'media'>(initialMode),[kind,setKind]=useState<'image'|'video'|'audio'>('video'),[text,setText]=useState(''),[location,setLocation]=useState(''),[files,setFiles]=useState<File[]>([]),[urls,setUrls]=useState<string[]>([]),[audio,setAudio]=useState(false),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[error,setError]=useState<string|null>(null),[success,setSuccess]=useState<string|null>(null),[receipt,setReceipt]=useState<{report_id:string;incident_id:string}|null>(null),[uploaded,setUploaded]=useState<number[]>([]);
 const [languagePreference,setLanguagePreference]=useState<LanguagePreference>({});
 const fileId=useId(),video=useRef<HTMLVideoElement>(null),controller=useRef<AbortController|null>(null),idempotency=useRef<string|null>(null);
 const attachmentKeys=useRef<string[]>([]);
 const [bulkErrors,setBulkErrors]=useState<Array<{index:number;error:string}>>([]);
 const recorder=useSourceRecorder(file=>{if(files.length>=4){setError('A report can include at most four attachments. Remove one before recording again.');return;}setFiles(current=>[...current,file]);});
 useEffect(()=>{const preview=files.map(file=>URL.createObjectURL(file));setUrls(preview);return()=>preview.forEach(url=>URL.revokeObjectURL(url));},[files]);
 useEffect(()=>()=>controller.current?.abort(),[]);
 useEffect(()=>{if(!video.current||!recorder.stream)return;video.current.srcObject=recorder.stream;void video.current.play().catch(()=>{});return()=>{if(video.current)video.current.srcObject=null;};},[recorder.stream]);
 const messages=text.split(/\r?\n/).filter(value=>Boolean(value.trim()));
 const bulkValid=messages.length>0&&messages.length<=MAX_BULK_REPORTS&&messages.every(message=>message.length<=MAX_REPORT_CHARACTERS);
 const draftCharacterLimit=mode==='bulk'?MAX_BULK_REPORTS*(MAX_REPORT_CHARACTERS+1)-1:MAX_REPORT_CHARACTERS;
 const viewer=citizen||!canReview(profile.role),blockedBulk=viewer&&mode==='bulk';
 const choose=(chosen:File[])=>{setError(null);if(chosen.length+files.length>4){setError('A report can include at most four attachments.');return;}for(const file of chosen){const invalid=validateMedia(file);if(invalid){setError(invalid);return;}}setFiles(current=>[...current,...chosen]);};
 const checkPreviewDuration=(file:File,duration:number)=>{
  if(controller.current||receipt)return;
  const invalid=validateMedia(file,duration);
  if(!invalid)return;
  setError(invalid);
  setFiles(current=>current.filter(item=>item!==file));
 };
 const submit=async(event:FormEvent)=>{
  event.preventDefault();
  if(controller.current)return;
  if(blockedBulk){setError('Bulk intake requires operator or administrator access. You can submit your own text or media report.');return;}
  setError(null);setSuccess(null);setBusy(true);
  const submission=new AbortController();
  controller.current=submission;
  try{
  if(demo){const added=workspace.addDemoReports(mode==='bulk'?messages:[text.trim()],mode==='bulk'?undefined:location,languagePreference,mode==='media'?files:[]);onDemoSubmitted?.(added.flatMap(incident=>incident.reports.map(report=>report.id)));setSuccess('Synthetic source saved for this browser session.');setText('');setFiles([]);return;}
  if(citizen){
    if(!outbox)throw new Error('Open your signed-in citizen dashboard to submit this report.');
    idempotency.current ??= crypto.randomUUID();
    await outbox.save(idempotency.current,{...languagePreference,text,reportedLocation:location||null,files:mode==='media'?files:[]});
    setSuccess('Saved on this device. Report delivery above shows when the server acknowledges it.');
    setText('');setFiles([]);setLocation('');return;
  }
  if(mode==='bulk'){if(!bulkValid)return;const body=serializeBulkRequest({messages,...languagePreference});if(!idempotency.current)idempotency.current=crypto.randomUUID();const data=await request<{accepted:unknown[]|number;errors:Array<{index:number;error:string}>}>('/api/reports/bulk',{method:'POST',headers:{'Idempotency-Key':idempotency.current},body});const accepted=Array.isArray(data.accepted)?data.accepted.length:data.accepted;setBulkErrors(data.errors??[]);if(data.errors?.length){setText(data.errors.map(item=>messages[item.index]).filter(Boolean).join('\n'));setError(`${accepted} reports received. Only rejected lines remain for correction and retry.`);}else{setSuccess(`${accepted} reports received.`);setText('');}idempotency.current=null;await workspace.reload();return;}
  let durable=receipt;
  if(!durable){
   idempotency.current ??= crypto.randomUUID();
   durable=await request<{report_id:string;incident_id:string}>('/api/reports',{
    method:'POST',headers:{'X-Submission-Owner':profile.id},
    body:JSON.stringify({...languagePreference,text,reportedLocation:location||null,idempotencyKey:idempotency.current,channel:'web'}),
   });
   setReceipt(durable);
  }
  for(let index=0;index<files.length;index++){
   if(uploaded.includes(index))continue;
   const file=files[index];
   const key=attachmentKeys.current[index]??=crypto.randomUUID();
   await uploadAttachment(file,durable.report_id,
    percent=>setProgress(Math.round((index+percent/100)/files.length*100)),
    submission.signal,{owner:profile.id,key});
   setUploaded(current=>[...current,index]);
  }
  setSuccess(files.length?'Source saved. Attachments uploaded privately and queued for server validation.':'Source saved and queued for assessment. Unknown facts remain Unknown.');await workspace.reload();
 }catch(cause){if(!(cause instanceof DOMException&&cause.name==='AbortError'))setError(errorMessage(cause));else setError('Attachment upload cancelled. Any acknowledged source report is preserved.');}finally{controller.current=null;setBusy(false);}};
 const changeMode=(next:typeof mode)=>{if(busy||recorder.recording||recorder.pending||receipt||viewer&&next==='bulk')return;setMode(next);setError(null);setSuccess(null);setBulkErrors([]);idempotency.current=null;};
 const reset=()=>{setReceipt(null);setUploaded([]);setFiles([]);setBulkErrors([]);setText('');setLocation('');setLanguagePreference({});setSuccess(null);setError(null);idempotency.current=null;attachmentKeys.current=[];};
 return <><div className="page-heading"><div>{!citizen&&<div className="eyebrow">A SOURCE IS THE FIRST STEP</div>}<h1>{citizen?'Report an incident':'Reports from the ground.'}</h1><p>{citizen?'Describe what you saw or heard, in the language you use.':'Preserve what was said. Let unknown details stay unknown.'}</p></div></div><div className={citizen?"citizen-intake":"intake-grid"}><Card className="intake-panel"><h2>{citizen?"Your report":"A clearer picture starts here."}</h2><p>{demo?'Use fictional messages and media. Attachments can be played from the feed until you leave or refresh this demo.':citizen?'Mixed languages and romanized text are welcome. Include a landmark if you know one.':'Submit a report in any Indian language, including mixed or romanized text. You can review manually while source processing is pending.'}</p>{viewer&&!citizen&&<p className="info-notice">You can submit your own reports; incident review requires an operator. Bulk intake requires operator or administrator access.</p>}<div className="intake-tabs">{[{value:'text',label:'Text report',Icon:FileText},{value:'bulk',label:'Bulk messages',Icon:Layers},{value:'media',label:'Image / video / voice',Icon:Video}].filter(tab=>!citizen||tab.value!=='bulk').map(tab=><button type="button" key={tab.value} className={mode===tab.value?'active':''} disabled={(viewer&&tab.value==='bulk')||busy||recorder.recording||recorder.pending||Boolean(receipt)} onClick={()=>changeMode(tab.value as typeof mode)}><tab.Icon aria-hidden="true"/>{tab.label}</button>)}</div>{error&&<p className="error-notice" role="alert">{error}{receipt?' The original text source is already saved. Retry the same attachment without creating another report.':''}</p>}{bulkErrors.length>0&&<div className="error-notice"><ul>{bulkErrors.map(item=><li key={item.index}>Original line {item.index+1}: {item.error}</li>)}</ul></div>}{recorder.error&&<p className="error-notice" role="alert">{recorder.error}</p>}{success&&<div className="success-notice" role="status"><Check aria-hidden="true"/><span>{success}{citizen&&receipt&&<> · Receipt {receipt.report_id.slice(0,8).toUpperCase()}</>}{!citizen&&receipt&&<><br/><Link href={`/incidents/${receipt.incident_id}`} style={{textDecoration:'underline'}}>Review this incident ↗</Link></>}</span></div>}<form onSubmit={event=>void submit(event)}><label className="field-label">{mode==='bulk'?'One original message per line':mode==='media'?'Source caption':'What is happening?'}<textarea className="text-area" value={text} required={mode!=='media'} maxLength={draftCharacterLimit} disabled={busy||blockedBulk||Boolean(receipt)} onChange={event=>{setText(event.target.value);idempotency.current=null;}} placeholder={mode==='bulk'?'One fictional report per line…':'Write the source statement as received…'}/><small>{mode==='bulk'?`${messages.length} / 100 reports · Up to 12,000 characters per source`:'Up to 12,000 characters. Your exact message is kept privately. Routine views and AI receive a masked copy.'}</small></label>{mode!=='bulk'&&<label className="field-label">Reported location · optional<Input value={location} maxLength={160} disabled={busy||blockedBulk||Boolean(receipt)} onChange={event=>{setLocation(event.target.value);idempotency.current=null;}} placeholder="Leave blank if unknown"/><small>Enter the incident site or a nearby landmark. You can share your device location separately from your receipt.</small></label>}{citizen && mode !== 'bulk' && <IncidentPin demo={demo} disabled={busy||Boolean(receipt)} value={location} onChange={value=>{setLocation(value);idempotency.current=null;}}/>}
 <TranslationFields value={languagePreference} bulk={mode==='bulk'} disabled={busy||blockedBulk||Boolean(receipt)||Boolean(success)} onChange={value=>{setLanguagePreference(value);idempotency.current=null;}}/>{mode==='media'&&<><div className="intake-tabs">{[{value:'image',label:'Images',Icon:ImagePlus},{value:'video',label:'Video',Icon:Video},{value:'audio',label:'Voice',Icon:Mic}].map(tab=><button type="button" key={tab.value} className={kind===tab.value?'active':''} disabled={(viewer&&tab.value==='bulk')||busy||recorder.recording||recorder.pending||Boolean(receipt)} onClick={()=>setKind(tab.value as typeof kind)}><tab.Icon aria-hidden="true"/>{tab.label}</button>)}</div><input id={fileId} className="sr-only" type="file" multiple={kind==='image'} aria-label="Choose source attachments" accept={kind==='image'?'image/jpeg,image/png,image/webp':kind==='video'?'video/mp4,video/webm,video/ogg':'audio/mpeg,audio/mp4,audio/wav,audio/webm,audio/ogg'} disabled={busy||recorder.recording||Boolean(receipt)} onChange={event=>{choose(Array.from(event.target.files??[]));event.target.value='';}}/><div className="upload-zone"><Upload aria-hidden="true"/><strong>{kind==='image'?'Keep the original image close.':kind==='video'?'A short clip can add context.':'A voice note is a source, too.'}</strong><p>{kind==='image'?'JPEG, PNG, WebP · 8 MiB each':kind==='video'?'MP4, WebM, Ogg · 25 MiB · 30 seconds':'MPEG, MP4, WAV, WebM, Ogg · 25 MiB · 60 seconds'} · Up to 4 attachments</p><div className="upload-controls"><Button type="button" variant="outline" size="sm" disabled={busy||recorder.recording||Boolean(receipt)} onClick={()=>document.getElementById(fileId)?.click()}><Upload aria-hidden="true"/>Choose {kind==='image'?'images':'file'}</Button>{kind!=='image'&&(recorder.recording?<Button type="button" variant="destructive" size="sm" onClick={recorder.stop}><Square aria-hidden="true"/>Stop recording</Button>:<Button type="button" variant="secondary" size="sm" disabled={busy||recorder.pending||Boolean(receipt)||files.length>=4} onClick={()=>void recorder.start(kind,audio)}>{kind==='video'?<Camera aria-hidden="true"/>:<Mic aria-hidden="true"/>}{recorder.pending?'Opening device…':kind==='video'?'Record video':'Record voice'}</Button>)}</div></div>{kind==='video'&&<label className="audio-checkbox"><input type="checkbox" checked={audio} disabled={busy||recorder.recording||recorder.pending} onChange={event=>setAudio(event.target.checked)}/>Include microphone audio when recording video</label>}{recorder.recording&&<><video ref={video} className="record-preview" muted playsInline hidden={kind==='audio'}/><p className="recording-time" role="status">Recording {kind} · {recorder.seconds}s / {kind==='video'?30:60}s{kind==='video'?audio?' · Audio on':' · Audio off':''}</p></>}{files.map((file,index)=><div key={`${file.name}-${index}`}><p className="upload-filename">{file.name} · {(file.size/1024/1024).toFixed(1)} MiB{uploaded.includes(index)?' · Uploaded':''}</p>{file.type.startsWith('image/')?<img src={urls[index]} alt={`Local preview: ${file.name}`} className="record-preview"/>:file.type.startsWith('video/')?<video controls playsInline preload="metadata" src={urls[index]} className="record-preview" onLoadedMetadata={event=>checkPreviewDuration(file,event.currentTarget.duration)}/>:<audio controls preload="metadata" src={urls[index]} style={{width:'100%'}} onLoadedMetadata={event=>checkPreviewDuration(file,event.currentTarget.duration)}/>}<Button type="button" variant="ghost" size="sm" disabled={busy||Boolean(receipt)} onClick={()=>setFiles(current=>current.filter((_,i)=>i!==index))}>Remove attachment</Button></div>)}{busy&&files.length>0&&<><progress className="upload-progress" value={progress} max={100} aria-label="Private upload progress"/><p className="intake-hint">{progress}% uploaded · Waiting for private storage acknowledgment</p></>}</>}<p className="intake-hint">{citizen?"You can check the review status in My reports.":<>New sources start unassessed. Media must pass server validation before playback. A transcription failure remains visible; manual review stays available.</>}</p><div className="intake-actions">{busy?<Button type="button" variant="outline" disabled={!receipt||!files.length} onClick={()=>controller.current?.abort()}>{receipt&&files.length?'Cancel upload':'Saving source…'}</Button>:success&&citizen&&onComplete?<Button type="button" onClick={onComplete}>View my reports</Button>:success&&citizen?<Button asChild><Link prefetch={false} href={demo?'/demo?view=citizen':'/citizen'}>View my reports</Link></Button>:success?<Button type="button" onClick={demo&&onComplete?onComplete:reset}>{demo?'Return to synthetic feed':'Submit another report'}</Button>:<Button type="submit" disabled={blockedBulk||recorder.recording||recorder.pending||(mode==='bulk'?!bulkValid:mode==='media'?!text.trim()&&!files.length:!text.trim())}>{busy&&<LoaderCircle className="spin" aria-hidden="true"/>}{receipt?'Retry attachment upload':mode==='bulk'?'Submit reports':demo?(citizen?'Submit demo report':'Add synthetic source'):'Submit private report'}</Button>}</div></form></Card>{!citizen&&<Card className="intake-sidebar"><h3>Original evidence. Human judgment.</h3>{[{title:'Preserve the source',text:'Statements and attachments remain distinct from model and operator assessments.'},{title:'Make uncertainty visible',text:'Missing places, people and urgency remain Unknown, never automatically Low.'},{title:'Review each need',text:'Rescue, medical care, food and other needs keep separate urgencies and statuses.'},{title:'Close the loop carefully',text:'Only a human can resolve a need. Every need must resolve before an incident archives.'}].map((step,index)=><div className="intake-step" key={step.title}><span className="step-number">{index+1}</span><div><strong>{step.title}</strong><p>{step.text}</p></div></div>)}</Card>}</div></>;
}
