import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {fields,parsePacket,type Fields} from '../domains/delivery/packet';

type Envelope = {packet:string} | {id:string;fields:Fields};
type Row = {rowid:number; submission:string; body:string; attempts:number};
export class RelayError extends Error {
  constructor(public status:number, message:string) {super(message);}
}
export class RelayQueue {
  private db:DatabaseSync;
  private active=false;
  constructor(path:string,private limit=500) {
    this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS deliveries(
        scope TEXT NOT NULL, submission TEXT NOT NULL, receipt TEXT UNIQUE NOT NULL, digest TEXT NOT NULL,
        body TEXT, report_id TEXT, attempts INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0,
        issue TEXT, received INTEGER NOT NULL, confirmed INTEGER, UNIQUE(scope,submission)
      );`);
  }
  close() {this.db.close();}
  save(input:Envelope,now=Date.now()):{id:string; receipt:string} {
    let scope:string,id:string,envelope:Envelope;
    if ('packet' in input) {
      const packet=parsePacket(input.packet);
      if (packet.until*1000<=now) throw new RelayError(400,'Reconnect to renew this delivery pass.');
      // The disconnected station cannot authenticate the account signature until forwarding.
      // A malformed copy must never reserve the real report's key on this station.
      scope='packet:'+createHash('sha256').update(input.packet).digest('hex');id=packet.id;envelope=input;
    } else {
      id=z.uuid().parse(input.id);scope='station';
      const [text,place,region,language]=fields.parse(input.fields);
      if (!text.trim() && !place?.trim()) throw new RelayError(400,'Add an observation or place.');
      envelope={id,fields:[text,place,region,language]};
    }
    const body=JSON.stringify(envelope);
    const canonical='packet' in envelope ? parsePacket(envelope.packet).fields : envelope.fields;
    const digest=createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM deliveries WHERE confirmed < ?').run(now-7*86400_000);
      const old=this.db.prepare('SELECT receipt,digest FROM deliveries WHERE scope=? AND submission=?').get(scope,id);
      if(old && old.digest!==digest) throw new RelayError(409,'This report key already has a different source.');
      const receipt=old ? String(old.receipt) : randomUUID();
      if (!old) {
        const total=this.db.prepare('SELECT count(*) AS n FROM deliveries').get();
        if (Number(total?.n)>=this.limit) throw new RelayError(507,'Hotspot storage is full. Keep your report and contact the station operator.');
        this.db.prepare('INSERT INTO deliveries(scope,submission,receipt,digest,body,received) VALUES (?,?,?,?,?,?)').run(scope,id,receipt,digest,body,now);
      }
      this.db.exec('COMMIT');
      return {id,receipt};
    } catch (error) {this.db.exec('ROLLBACK');throw error;}
  }
  status(receipt:string) {
    const row=this.db.prepare('SELECT report_id,issue FROM deliveries WHERE receipt=?').get(receipt);
    if (!row) throw new RelayError(404,'Hotspot receipt unavailable.');
    return {reportId:row.report_id ? String(row.report_id) : null,needsAttention:Boolean(row.issue)};
  }
  retryHeld() {
    return this.db.prepare('UPDATE deliveries SET issue=NULL,next_try=0,attempts=0 WHERE issue IS NOT NULL AND body IS NOT NULL').run().changes;
  }
  async forward(send:(input:Envelope,received:number)=>Promise<Response>,now=Date.now()) {
    if (this.active) return;
    this.active=true;
    try {
      const rows=this.db.prepare('SELECT rowid,submission,body,attempts,received FROM deliveries WHERE body IS NOT NULL AND issue IS NULL AND next_try<=? ORDER BY next_try,rowid LIMIT 12').all(now) as unknown as (Row & {received:number})[];
      for (const row of rows) {
        let issue:string|null=null;
        try {
          const response=await send(JSON.parse(row.body),row.received);
          if (response.ok) {
            const receipt=z.object({id:z.uuid(),report_id:z.uuid()}).parse(await response.json());
            if (receipt.id===row.submission) {
              this.db.prepare('UPDATE deliveries SET report_id=?,confirmed=?,body=NULL WHERE rowid=?').run(receipt.report_id,now,row.rowid);
              continue;
            }
          } else if ([400,409,413,422].includes(response.status)) {
            issue='Central intake requires operator attention ('+response.status+').';
          }
        } catch { /* A missing or interrupted receipt leaves the source in the queue. */ }
        this.db.prepare('UPDATE deliveries SET attempts=attempts+1,next_try=?,issue=? WHERE rowid=?')
          .run(now+Math.min(300_000,5000*2**Math.min(6,row.attempts)),issue,row.rowid);
      }
    } finally {this.active=false;}
  }
}
