export type RescueStatus = 'on_the_way' | 'arrived';

export interface RescuePoint {
  sessionId: string | null;
  latitude: number;
  longitude: number;
  accuracy: number;
  startedAt: string;
  expiresAt: string;
  capturedAt: string;
  receivedAt: string;
}

export interface RescueTrackingState {
  reportId: string;
  active: boolean;
  assignmentRevision: number;
  controlVersion: number;
  sessionVersion: number;
  assignment: null | {
    responderId: string;
    teamName: string;
    status: RescueStatus;
    assignedAt: string;
  };
  teamPoint: RescuePoint | null;
  victimPoint: RescuePoint | null;
  destination: null | { label: string; latitude: number; longitude: number };
  victimAccess: { allowed: boolean; canAllow: boolean; expiresAt: string | null };
  permissions: { canAssign: boolean; canPublish: boolean; canGrant: boolean };
}

export interface RescueTask {
  reportId: string;
  title: string;
  teamName: string;
  status: RescueStatus;
}

export interface RescueConsent {
  id: string;
  base: number;
  assignmentRevision: number;
  start: number;
}

export interface RescueFix {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
}
