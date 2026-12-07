import { memo } from 'react';
import { ArrowRight, Bookmark, Check, Clock3, FileText, LoaderCircle, MapPin, MessageSquare, Users, Video } from 'lucide-react';
import type { Report } from '../../../packages/core/src/types';
import { capitalise, displayValue, reviewStatus } from './feed';

export const ReportCard=memo(function ReportCard({report,selected,onSelect,onSave,onNote,busy}:{report:Report;selected:boolean;onSelect:(report:Report)=>void;onSave:(report:Report)=>void;onNote:(report:Report)=>void;busy:boolean}) {
 const location=report.reportedLocation??report.extraction?.location;
 const people=report.extraction?.people;
 const resources=report.extraction?.resources;
 const time=new Date(report.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
 return <article className={`post ${selected?'selected':''}`} aria-label={`Report ${report.id}`}>
  <div className="post-header"><div className="source-avatar">{report.sourceType==='video'?<Video aria-hidden="true"/>:<FileText aria-hidden="true"/>}</div><div className="post-source"><strong>{report.sourceType==='video'?'Video from the ground':'Community report'}</strong><small><time dateTime={report.createdAt}>{time}</time> · {report.id.slice(0,12)}</small></div><span className={`priority priority-label ${report.priority}`}>{capitalise(report.priority)}</span></div>
  <div className="post-copy"><h3>{report.sourceType==='video'?'ORIGINAL CAPTION':'ORIGINAL MESSAGE'}</h3><p className="original-message">{report.message||'No caption provided'}</p>{report.extraction?.languages.length ? <div className="language">{report.extraction.languages.map(language=>({en:'English',hi:'Hindi',bn:'Bengali',unknown:'Language unknown'})[language]).join(' + ')}</div>:null}</div>
  {report.sourceType==='video' && <div className={report.media?.status==='ready'?'post-video':'processing-media'}>
   {report.media?.status==='ready'&&report.media.url ? <><video controls playsInline preload="metadata" src={report.media.url} aria-label="Original report video"/><div className="video-meta"><span>{report.media.fileName}</span><span>{report.media.durationSeconds===null?'Duration unknown':`${Math.round(report.media.durationSeconds)}s`} · Private source</span></div></> : <div><Video aria-hidden="true"/><strong>{report.media?.status==='rejected'?'Video could not be prepared':'Preparing private video'}</strong><small>{report.media?.error??'Playback appears after server validation. The report remains available for manual review.'}</small></div>}
  </div>}
  <div className="post-facts"><span className={`fact ${location?'':'unknown'}`}><MapPin aria-hidden="true"/>{displayValue(location)}</span><span className={`fact ${people===null||people===undefined?'unknown':''}`}><Users aria-hidden="true"/>{people===null||people===undefined?'People: Unknown':`${people} reported`}</span><span className={`fact ${resources?.length?'':'unknown'}`}>{resources?.length?resources.join(' · '):'Need: Unknown'}</span></div>
  <div className="post-reason"><strong>{report.assessment?'Operator assessment':report.extraction?'Why this priority':'Awaiting assessment'}</strong> · {report.assessment?.reason??report.reason}</div>
  <div className="post-actions"><button type="button" className={`icon-button ${report.saved?'saved':''}`} aria-label={report.saved?'Unsave report':'Save report'} aria-pressed={report.saved} disabled={busy} onClick={()=>onSave(report)}><Bookmark aria-hidden="true"/><span>{report.saved?'Saved':'Save'}</span></button><button type="button" className="icon-button" aria-label="Add operator note" onClick={()=>onNote(report)}><MessageSquare aria-hidden="true"/><span>Note</span></button><button type="button" className="review-button" onClick={()=>onSelect(report)}>Review report<ArrowRight aria-hidden="true"/></button></div>
  <div className={`post-status ${report.verificationStatus==='operator_reviewed'?'reviewed':''} ${report.verificationStatus==='rejected'?'rejected':''}`}>{report.verificationStatus==='operator_reviewed'?<Check aria-hidden="true"/>:<span className="status-dot"/>}{reviewStatus(report)}{report.verifiedLocation?' · Location independently recorded':' · Location not verified'}</div>
  {report.note&&<p className="post-note">Operator note · {report.note}</p>}
  {report.processingStatus!=='ready'&&<div className={`processing-status ${report.processingStatus==='failed'?'failed':''}`}>{report.processingStatus==='processing'?<LoaderCircle className="spin" aria-hidden="true"/>:<Clock3 aria-hidden="true"/>}{report.processingStatus==='failed'?(report.processingError??'Analysis unavailable. Manual review is open.'):`${capitalise(report.processingStatus)} for analysis · Manual review is open`}</div>}
 </article>;
});
