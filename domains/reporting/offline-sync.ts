import {ApiError,errorMessage, request} from '../../hooks/api';
import {uploadAttachment} from '../media/uploads';
import {checkpoint, claimLease, finishOffline, pendingFile, pendingFor, releaseLease, type SyncLease} from './offline-store';

export async function syncOffline(
  owner: string, signal: AbortSignal, changed: (acceptedId?: string) => void,
) {
  const deliver = async (signal:AbortSignal, lease?:SyncLease) => {
    for (let entry of (await pendingFor(owner)).sort((a,b) => a.savedAt-b.savedAt)) {
      if (signal.aborted || !navigator.onLine) break;
      try {
        if (!entry.reportId) {
          const data = await request<{report_id:string}>('/api/reports',{
            method:'POST', signal, headers:{'X-Submission-Owner':owner},
            body:JSON.stringify({...entry.source, channel:'web', idempotencyKey:entry.id}),
          });
          if (typeof data.report_id !== 'string' || !data.report_id) throw new Error('The server did not return a report receipt.');
          const next = {...entry, reportId:data.report_id, error:undefined,errorStatus:undefined};
          await checkpoint(next,undefined,lease);
          entry = next;
          changed();
        }
        for (const key of entry.remaining) {
          signal.throwIfAborted();
          const file = await pendingFile(entry,key);
          if (!file) throw new Error('The saved attachment is missing from device storage.');
          await uploadAttachment(file,entry.reportId!,undefined,signal,{owner,key});
          const next = {...entry, remaining:entry.remaining.filter(item => item !== key), error:undefined,errorStatus:undefined};
          await checkpoint(next,key,lease);
          entry = next;
          changed();
        }
        await finishOffline(entry,lease);
        changed(entry.reportId);
      } catch (error) {
        if (signal.aborted) break;
        await checkpoint({...entry, error:errorMessage(error),errorStatus:error instanceof ApiError?error.status:undefined},undefined,lease);
        changed();
      }
    }
  };
  // A closed tab releases its Web Lock. On older browsers a short, renewable IndexedDB
  // lease expires after a crash and fences late writes from suspended tabs.
  if (navigator.locks) {
    await navigator.locks.request('sahay-report-sync:'+owner,{signal},() => deliver(signal));
    return;
  }
  const lease = {owner,token:crypto.randomUUID()};
  if (!await claimLease(lease)) return;
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener('abort',stop,{once:true});
  if (signal.aborted) stop();
  const timer = setInterval(() => {void claimLease(lease,true).then(ok => {if (!ok) stop();},stop);},10_000);
  try {await deliver(controller.signal,lease);}
  finally {
    clearInterval(timer);
    signal.removeEventListener('abort',stop);
    await releaseLease(lease);
  }
}
