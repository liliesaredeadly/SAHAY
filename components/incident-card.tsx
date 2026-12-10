'use client';

import {useEffect, useRef, useState} from 'react';
import {ArrowUpRight, CheckCheck, Clock3, ImageIcon, MapPin, Play, ShieldQuestion} from 'lucide-react';
import type {Incident, MediaAsset} from '../types/domain';
import {formatTime} from '../lib/dates';
import {queueRank, urgencyRank} from '../hooks/incident-feed';
import {request} from '../hooks/api';
import {humanise, needNames} from './domain-format';
import {lifecycleLabels} from '../domains/review/lifecycle';
import {MediaAttachment} from './media-attachment';
import {Modal} from './modal';
import styles from './field-card.module.css';

const trainingScenes: Record<string, {photo: string; clip?: string}> = {
  'demo-report-1': {photo: '/field/river.webp', clip: '/field/river-study.mp4'},
  'demo-report-3': {photo: '/field/first-aid.webp'},
};
const priority = ['Critical · Immediate danger', 'Critical', 'High', 'Medium', 'Low', 'Unassessed'];

export function IncidentCard({incident, demo = false, lead = false, onReview}: {
  incident: Incident; demo?: boolean; lead?: boolean; onReview: () => void;
}) {
  const [playing, setPlaying] = useState<MediaAsset | 'training' | null>(null);
  const source = incident.reports[0];
  const assets = incident.reports.flatMap(report => report.media);
  const scene = demo && source && assets.length === 0 ? trainingScenes[source.id] : undefined;
  const readyPhoto = assets.find(asset => asset.kind === 'image' && asset.status === 'ready');
  const photoId = readyPhoto?.id;
  const localPhoto = readyPhoto?.playbackUrl;
  const article = useRef<HTMLElement>(null);
  const [signed, setSigned] = useState<{id: string; url: string} | null>(null);
  const [failedPhoto, setFailedPhoto] = useState<string>();
  useEffect(() => {
    if (!article.current || !photoId || localPhoto || demo) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void request<{url: string}>('/api/media/' + encodeURIComponent(photoId), {signal: controller.signal})
        .then(({url}) => {if (!controller.signal.aborted) setSigned({id: photoId, url});})
        .catch(() => {}); // Opening the attachment separately provides a fresh link and a retry action.
    }, {rootMargin: '150px'});
    observer.observe(article.current);
    return () => {observer.disconnect(); controller.abort();};
  }, [photoId, localPhoto, demo]);
  const photo = scene?.photo ?? localPhoto ?? (signed && signed.id === photoId ? signed.url : undefined);
  const showPhoto = Boolean(photo && photo !== failedPhoto);
  const rank = queueRank(incident);
  const drivingNeed = rank < urgencyRank(incident.severity)
    ? incident.needs.find(need => need.status !== 'RESOLVED' && urgencyRank(need.urgency) === rank) : undefined;
  const place = (incident.locationVerified ? incident.reportedLocation : source?.reportedLocation) || 'Location unknown';
  const confirmed = incident.verificationStatus === 'confirmed';
  const failed = incident.reports.some(report => report.processingStatus === 'failed');
  const busy = incident.reports.some(report => ['queued', 'processing'].includes(report.processingStatus));
  return <article ref={article} className={styles.card} aria-label={incident.title} data-lead={lead}>
    <div className={showPhoto ? styles.visual : styles.plain}>
      {showPhoto && <img className={styles.photo} src={photo ?? undefined} alt={scene ? '' : 'Source photo: ' + readyPhoto?.filename}
        onError={() => setFailedPhoto(photo ?? undefined)} loading={lead ? 'eager' : 'lazy'} fetchPriority={lead ? 'high' : 'auto'}/>}
      <div className={styles.cardTop}>
        <span className={styles.priority} data-rank={rank}><i/>{priority[rank] ?? 'Unassessed'}</span>
        {showPhoto && <span className={styles.credit}>{scene ? 'AI-generated scene' : 'Source photo'}</span>}
      </div>
      <div className={styles.headline}>
        <span className={styles.place}><MapPin aria-hidden="true"/>{place}</span>
        <h2>{incident.title}</h2>
        {scene?.clip && <button className={styles.play} type="button" onClick={() => setPlaying('training')}>
          <Play fill="currentColor" aria-hidden="true"/>Play demo clip</button>}
      </div>
    </div>
    <div className={styles.body}>
      <div className={styles.byline}><span>{incident.disasterDomain ? humanise(incident.disasterDomain) : 'Community report'}</span>
        <span>·</span><time dateTime={incident.createdAt}>{formatTime(incident.createdAt)}</time>
        {source?.language.length > 0 && <span className={styles.lang}>{source.language.join(' / ')}</span>}
        {incident.escalatedAt && incident.status==='active' && <strong className={styles.lang}>Escalated</strong>}
      </div>
      {source?.originalText && <blockquote dir="auto">{source.originalText}</blockquote>}
      <p className={styles.reason}><strong>Priority reason</strong> {drivingNeed?.explanation || incident.explanation}</p>
      {drivingNeed && <span className={styles.reason}>{needNames[drivingNeed.domain]}</span>}
      {assets.length > 0 && <div className={styles.attachments}>{assets.map(asset => asset.status === 'ready'
        ? <button type="button" key={asset.id} onClick={() => setPlaying(asset)}>
            {asset.kind === 'image' ? <ImageIcon aria-hidden="true"/> : <Play aria-hidden="true"/>}
            {asset.kind === 'image' ? 'View photo' : asset.kind === 'audio' ? 'Play audio' : 'Play video'} · {asset.filename}
          </button>
        : <span key={asset.id}>{asset.filename} · {humanise(asset.status)}</span>)}</div>}
      {(failed || busy) && <div className={styles.processing}><Clock3 aria-hidden="true"/>{failed ? 'Processing unavailable · Review manually' : 'Processing source'}</div>}
      <footer className={styles.footer}>
        <span className={styles.verify} data-confirmed={confirmed}>{confirmed ? <CheckCheck aria-hidden="true"/> : <ShieldQuestion aria-hidden="true"/>}
          {incident.lifecycle ? lifecycleLabels[incident.lifecycle] : confirmed ? 'Operator confirmed' : incident.verificationStatus === 'rejected' ? 'Rejected by operator' : 'Needs human verification'}</span>
        <button type="button" onClick={onReview}>Review report<ArrowUpRight aria-hidden="true"/></button>
      </footer>
    </div>
    {playing && <Modal title={playing === 'training' ? 'Demo clip' : 'Source attachment'} wide onClose={() => setPlaying(null)}>
      {playing === 'training' && scene?.clip ? <div className={styles.player}>
        <video src={scene.clip} controls autoPlay muted playsInline aria-label="Illustrative flood scene"/>
        <p>Animated AI-generated photograph for this synthetic report.</p>
      </div> : playing !== 'training' && <MediaAttachment asset={playing} demo={demo} startPlayback/>}
    </Modal>}
  </article>;
}
