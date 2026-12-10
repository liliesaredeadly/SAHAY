import 'server-only';
import {dbError, HttpError} from '../../lib/security/http';

export function checkOperation(error: {code?: string; message?: string}|null) {
  if (!error) return;
  const messages: Record<string,[number,string]> = {
    NOT_FOUND: [404,'This operational record could not be found.'],
    CAPACITY_RESERVED: [409,'The recorded capacity must cover active reservations. Release the relevant reservations first.'],
    INSUFFICIENT_CAPACITY: [409,'There is too little available capacity for that quantity. Review the current inventory.'],
    ALREADY_RESERVED: [409,'This resource already has an active reservation for this need.'],
    RESERVATION_UNAVAILABLE: [409,'This reservation has already been released or belongs to another incident.'],
    VERIFICATION_REQUIRED: [400,'Confirm the incident assessment before approving a reservation.'],
    CAPABILITY_MISMATCH: [400,'Choose a resource recorded for this need domain.'],
    OPEN_NEED_REQUIRED: [400,'Choose an unresolved need belonging to this incident.'],
    ASSIGNMENT_REQUIRED: [400,'Approve a reservation before recording work in progress.'],
    REOPEN_REQUIRED: [400,'Reopen the incident before making this change.'],
  };
  const match = messages[error.message ?? ''];
  if (match) throw new HttpError(...match);
  if (error.code === '23505') throw new HttpError(409,'This resource is already recorded. Refresh the inventory to update its capacity.');
  dbError(error);
}
