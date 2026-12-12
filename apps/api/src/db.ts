import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import pg, { type PoolClient } from 'pg';

type Row = Record<string, any>;
type DatabaseContext = {client?: PoolClient; sqliteLocked?: boolean; connectionError?: Error};
export class Database {
  kind: 'sqlite' | 'postgres';
  private sqlite?: DatabaseSync;
  private pool?: pg.Pool;
  private context = new AsyncLocalStorage<DatabaseContext>();
  private gate: Promise<void> = Promise.resolve();
  constructor(options: {file?: string; url?: string}) {
    this.kind = options.url ? 'postgres' : 'sqlite';
    if (options.url) {
      this.pool = new pg.Pool({connectionString: options.url, max: 8, connectionTimeoutMillis: 5000,
        // Cancel work on PostgreSQL itself; a client-only timeout leaves queries running.
        statement_timeout: 10000, query_timeout: 12000, idle_in_transaction_session_timeout: 15000});
      // pg discards failed idle clients before emitting this event. Never log its
      // error object, which can contain SQL, connection details or source values.
      this.pool.on('error',()=>console.error(JSON.stringify({event:'reference_database_idle_failure'})));
    }
    else { this.sqlite = new DatabaseSync(options.file!); this.sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;'); }
  }
  private async locked<T>(fn: () => Promise<T>): Promise<T> {
    const previous=this.gate; let release!:()=>void;
    this.gate=new Promise<void>(resolve=>{release=resolve;}); await previous;
    try { return await fn(); } finally { release(); }
  }
  private sqliteQuery(sql:string,values:unknown[]):Row[] {
    const expanded:unknown[]=[];
    const statement=this.sqlite!.prepare(sql.replace(/\$(\d+)/g,(_match,index)=>{expanded.push(values[Number(index)-1]);return '?';}));
    const params=expanded.map(value=>value===undefined?null:typeof value==='boolean'?Number(value):value) as Array<string|number|null>;
    if (/^\s*(SELECT|WITH|PRAGMA)/i.test(sql)||/\bRETURNING\b/i.test(sql)) return statement.all(...params) as Row[];
    statement.run(...params); return [];
  }
  async q(sql:string,values:unknown[]=[]):Promise<Row[]> {
    const context=this.context.getStore();
    if(context?.connectionError)throw context.connectionError;
    if(this.pool) return (await (context?.client??this.pool).query(sql,values)).rows;
    if(context?.sqliteLocked) return this.sqliteQuery(sql,values);
    return this.locked(async()=>this.sqliteQuery(sql,values));
  }
  async tx<T>(fn:()=>Promise<T>):Promise<T> {
    if(this.context.getStore()) return fn();
    if(this.pool) {
      const client=await this.pool.connect();
      const context:DatabaseContext={client};
      const failed=(error:Error)=>{context.connectionError??=error;};
      client.on('error',failed);
      let discard=false;
      try {
        await client.query('BEGIN');
        const result=await this.context.run(context,fn);
        if(context.connectionError)throw context.connectionError;
        await client.query('COMMIT');
        return result;
      } catch(error) {
        if(context.connectionError)discard=true;
        else try {await client.query('ROLLBACK');}catch{discard=true;}
        throw error;
      } finally {
        client.removeListener('error',failed);
        client.release(discard||Boolean(context.connectionError));
      }
    }
    return this.locked(()=>this.context.run({sqliteLocked:true},async()=>{
      this.sqlite!.exec('BEGIN IMMEDIATE');
      try {const result=await fn();this.sqlite!.exec('COMMIT');return result;}
      catch(error){this.sqlite!.exec('ROLLBACK');throw error;}
    }));
  }
  async close(){if(this.pool)await this.pool.end();else this.sqlite?.close();}
}
export async function openDatabase(dataDir:string,url?:string) {
  await mkdir(dataDir,{recursive:true}); const db=new Database({file:join(dataDir,'sahay.sqlite'),url});
  const serial=db.kind==='sqlite'?'INTEGER PRIMARY KEY AUTOINCREMENT':'BIGSERIAL PRIMARY KEY';
  const statements=[
    'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL, priority_rank INTEGER NOT NULL, review_status TEXT NOT NULL, processing_status TEXT NOT NULL, saved INTEGER NOT NULL, search_text TEXT NOT NULL, payload TEXT NOT NULL, raw_key TEXT, ready_key TEXT, idempotency_key TEXT, UNIQUE(session_id,idempotency_key))',
    'CREATE INDEX IF NOT EXISTS reports_queue ON reports(session_id,priority_rank,created_at,id)',
    'CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, report_id TEXT NOT NULL UNIQUE REFERENCES reports(id) ON DELETE CASCADE, session_id TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL, retry_count INTEGER NOT NULL DEFAULT 0, available_at BIGINT NOT NULL, lease_until BIGINT NOT NULL, last_error TEXT)',
    'CREATE INDEX IF NOT EXISTS jobs_available ON jobs(state,available_at,lease_until)',
    'CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE, session_id TEXT NOT NULL, created_at TEXT NOT NULL, payload TEXT NOT NULL)',
    'CREATE INDEX IF NOT EXISTS audit_report ON audit(session_id,report_id,created_at)',
    'CREATE TABLE IF NOT EXISTS events (seq '+serial+', session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, report_id TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL)',
    'CREATE INDEX IF NOT EXISTS events_session ON events(session_id,seq)'
    ,'CREATE TABLE IF NOT EXISTS usage_counters (id TEXT PRIMARY KEY, count INTEGER NOT NULL)'
  ];
  for(const sql of statements)await db.q(sql);
  if(db.kind==='postgres')await db.q('ALTER TABLE jobs ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0');
  else if(!(await db.q('PRAGMA table_info(jobs)')).some(column=>column.name==='retry_count')){
    try{await db.q('ALTER TABLE jobs ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0');}
    catch(error){if(!(await db.q('PRAGMA table_info(jobs)')).some(column=>column.name==='retry_count'))throw error;}
  }
  return db;
}
