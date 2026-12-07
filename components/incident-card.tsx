'use client';

import {ArrowUpRight, CheckCheck, Clock3, FileText, MapPin, Paperclip, ShieldQuestion} from 'lucide-react';
import {formatTime} from '../lib/dates';
import type {Incident} from '../types/domain';
import {Button} from './ui/button';
import {Badge} from './ui/badge';
import {humanise, needNames, priorityClass, severityText, statusNames} from './domain-format';
import {queueRank, urgencyRank} from '../hooks/incident-feed';

export function IncidentCard({incident, selected, onReview}: {incident: Incident; selected: boolean; onReview: () => void}) {
  const source = incident.reports[0];
  const attachments = incident.reports.reduce((count, report) => count + report.media.length, 0);
  const processing = incident.reports.some(report => ['queued', 'processing'].includes(report.processingStatus));
  const failed = incident.reports.some(report => report.processingStatus === 'failed');
  const rank = queueRank(incident);
  const drivingNeed = rank < urgencyRank(incident.severity)
    ? incident.needs.find(need => need.status !== 'RESOLVED' && urgencyRank(need.urgency) === rank) : undefined;
  const verified = incident.verificationStatus === 'confirmed';
  const place = incident.locationVerified ? incident.reportedLocation : source?.reportedLocation;

  return <article className={'incident-card' + (selected ? ' selected' : '')} aria-label={incident.title}>
    <div className="incident-card-header">
      <div className="source-avatar">{attachments ? <Paperclip aria-hidden="true"/> : <FileText aria-hidden="true"/>}</div>
      <div className="source-meta"><strong>{incident.disasterDomain ? humanise(incident.disasterDomain) : 'Unclassified'} · Community report</strong>
        <small><time dateTime={incident.createdAt}>{formatTime(incident.createdAt)}</time> · INC-{incident.id.slice(0,8).toUpperCase()}
          {attachments > 0 && ' · ' + attachments + (attachments === 1 ? ' attachment' : ' attachments')}
        </small>
      </div>
      <Badge className={priorityClass(drivingNeed?.urgency ?? incident.severity)}>
        {drivingNeed ? drivingNeed.urgency + ' · ' + needNames[drivingNeed.domain] : severityText(incident.severity)}
      </Badge>
    </div>
    <div className="incident-copy">
      <h3>{incident.title}</h3>
      <p className="source-message" dir="auto">{source?.originalText || 'No written source available.'}</p>
      <div className="source-language">Original source{source?.language.length ? ' · ' + source.language.join(' + ') : ''}</div>
    </div>
    <div className={'incident-location' + (place ? '' : ' unknown-place')}><MapPin aria-hidden="true"/>
      <span>{place || 'Location unknown'}{incident.locationVerified && ' · Coordinates verified'}</span>
    </div>
    <div className="need-chips">
      {incident.needs.slice(0,4).map(need => <span className="need-chip" key={need.id}><b>{need.urgency ?? '?'}</b>
        {needNames[need.domain]}<span className="need-dot"/>{statusNames[need.status]}</span>)}
      {!incident.needs.length && <span className="need-chip">Needs unassessed</span>}
      {incident.needs.length > 4 && <span className="need-chip">+{incident.needs.length - 4} more</span>}
    </div>
    <p className="incident-explanation"><strong>{drivingNeed ? 'Priority reason' : 'Assessment'}</strong> · {drivingNeed?.explanation || incident.explanation}</p>
    {processing && <div className="processing-line"><Clock3 aria-hidden="true"/>Source processing · Manual review available</div>}
    {failed && <div className="processing-line error"><Clock3 aria-hidden="true"/>Source processing unavailable · Review manually</div>}
    <div className="incident-card-footer">
      <span className={'verification-label ' + incident.verificationStatus}>{verified ? <CheckCheck aria-hidden="true"/> : <ShieldQuestion aria-hidden="true"/>}
        {verified ? 'Operator confirmed' : incident.verificationStatus === 'rejected' ? 'Rejected by operator' : 'Needs human verification'}
      </span>
      <Button size="sm" variant="secondary" onClick={onReview}>Review report<ArrowUpRight aria-hidden="true"/></Button>
    </div>
  </article>;
}
