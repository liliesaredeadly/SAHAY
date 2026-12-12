import type {LanguagePreference} from './regions';
import {recoveryOwner} from './offline-recovery';

export interface OfflineInput extends LanguagePreference {
  text: string;
  reportedLocation: string | null;
  files: File[];
}

export interface PendingReport {
  owner: string;
  id: string;
  savedAt: number;
  source: Omit<OfflineInput, 'files'>;
  remaining: string[];
  reportId?: string;
  error?: string;
  errorStatus?: number;
}

const dbName = 'sahay-citizen-submissions';
async function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve,reject) => {
    const opening = indexedDB.open(dbName,2);
    opening.onupgradeneeded = event => {
      if (event.oldVersion < 1) {
        const reports = opening.result.createObjectStore('reports',{keyPath:['owner','id']});
        reports.createIndex('owner','owner');
        opening.result.createObjectStore('attachments');
      }
      opening.result.createObjectStore('leases');
    };
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
}

export interface SyncLease {owner:string; token:string}
const leaseMs = 45_000;
export async function claimLease(lease:SyncLease, renew = false) {
  let claimed = false;
  await write(['leases'],tx => {
    const table = tx.objectStore('leases');
    const current = table.get(lease.owner);
    current.onsuccess = () => {
      if (renew && (current.result?.token !== lease.token || current.result.until <= Date.now())) return;
      if (current.result && current.result.token !== lease.token && current.result.until > Date.now()) return;
      table.put({token:lease.token,until:Date.now()+leaseMs},lease.owner);
      claimed = true;
    };
  });
  return claimed;
}

export function releaseLease(lease:SyncLease) {
  return write(['leases'], tx => {
    const table = tx.objectStore('leases');
    const current = table.get(lease.owner);
    current.onsuccess = () => {if (current.result?.token === lease.token) table.delete(lease.owner);};
  });
}

async function write(stores: string[], change: (tx:IDBTransaction) => void, lease?:SyncLease) {
  const db = await openStore();
  try {
    await new Promise<void>((resolve,reject) => {
      const tx = db.transaction(lease ? [...stores,'leases'] : stores,'readwrite',{durability:'strict'});
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('The device could not save this change.'));
      const apply = () => {try {change(tx);} catch (error) {tx.abort(); reject(error);}};
      if (!lease) {apply();return;}
      const current = tx.objectStore('leases').get(lease.owner);
      current.onsuccess = () => {
        if (current.result?.token === lease.token && current.result.until > Date.now()) apply();
        else {tx.abort();reject(new Error('Another tab has taken over delivery.'));}
      };
    });
  } finally {db.close();}
}

async function read<T>(store: string, query: (table:IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openStore();
  try {
    return await new Promise<T>((resolve,reject) => {
      const result = query(db.transaction(store).objectStore(store));
      result.onsuccess = () => resolve(result.result);
      result.onerror = () => reject(result.error);
    });
  } finally {db.close();}
}

export async function saveOffline(owner: string, key: string, input: OfflineInput) {
  const {files, text, reportedLocation, ...language} = input;
  const remaining = files.map(() => crypto.randomUUID());
  const entry: PendingReport = {
    owner, id:key, savedAt:Date.now(), remaining,
    source:{...language, text, reportedLocation},
  };
  // A committed report always has all its blobs, including after a quota failure or tab close.
  try {
    await write(['reports','attachments'], tx => {
      tx.objectStore('reports').add(entry);
      files.forEach((file,index) => {
        tx.objectStore('attachments').add(file,[owner,key,remaining[index]]);
      });
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') {
      throw new Error('Device storage is full. Your report has not been saved. Free up space or choose a smaller attachment, then submit again.');
    }
    throw new Error('The device could not save this report. Keep the form open and try again.');
  }
}

export function pendingFor(owner: string): Promise<PendingReport[]> {
  return read('reports',table => table.index('owner').getAll(owner));
}

// Move a text-only draft into the authenticated outbox atomically, preserving its idempotency key.
export async function claimOfflineDraft(owner: string, code: string) {
  const partition = await recoveryOwner(code);
  let claimed = false;
  await write(['reports'], tx => {
    const table = tx.objectStore('reports');
    const get = table.index('owner').get(partition);
    get.onsuccess = () => {
      const entry: PendingReport | undefined = get.result;
      if (!entry || entry.remaining.length || entry.reportId) return;
      table.add({...entry, owner});
      table.delete([partition, entry.id]);
      claimed = true;
    };
  });
  if (!claimed) throw new Error('No unclaimed report matches that code in this browser.');
}

export function pendingFile(entry: PendingReport, key: string): Promise<File | undefined> {
  return read('attachments',table => table.get([entry.owner,entry.id,key]));
}

export function checkpoint(entry: PendingReport, uploaded?: string, lease?:SyncLease) {
  return write(uploaded ? ['reports','attachments'] : ['reports'], tx => {
    tx.objectStore('reports').put(entry);
    if (uploaded) tx.objectStore('attachments').delete([entry.owner,entry.id,uploaded]);
  },lease);
}

export function finishOffline(entry: PendingReport, lease?:SyncLease) {
  return write(['reports'], tx => tx.objectStore('reports').delete([entry.owner,entry.id]),lease);
}
