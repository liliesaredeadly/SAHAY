import type {Incident, IncidentLifecycle} from '../../types/domain';

export const lifecycleLabels: Record<IncidentLifecycle, string> = {
  received: 'Received', processing: 'Processing', needs_verification: 'Needs Verification',
  verified: 'Verified', assigned: 'Assigned', in_progress: 'In Progress', resolved: 'Resolved', rejected: 'Rejected',
};

// Terminal and human decisions take precedence over a late worker completion or a queued retry.
export function incidentLifecycle(
  incident: Pick<Incident,'status'|'verificationStatus'|'reports'>,
  responseStage?: 'assigned'|'in_progress'|null,
  humanEdited = false,
): IncidentLifecycle {
  if (incident.status !== 'active') return incident.status;
  if (incident.verificationStatus === 'confirmed') return responseStage ?? 'verified';
  if (humanEdited || incident.reports.some(report => ['ready','failed'].includes(report.processingStatus))) return 'needs_verification';
  if (incident.reports.some(report => report.processingStatus === 'processing')) return 'processing';
  return 'received';
}
