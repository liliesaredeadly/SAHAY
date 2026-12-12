import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {afterAll,beforeAll,expect,it} from 'vitest';
const db=new PGlite();
const operator='10000000-0000-4000-8000-000000000001',admin='10000000-0000-4000-8000-000000000002',citizen='10000000-0000-4000-8000-000000000003';
beforeAll(async()=>{
 await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
 for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort())await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
 await db.query('INSERT INTO auth.users(id) VALUES($1),($2),($3)',[operator,admin,citizen]);
 await db.query("UPDATE public.profiles SET role=CASE WHEN id=$1 THEN 'operator' WHEN id=$2 THEN 'administrator' ELSE 'citizen' END",[operator,admin]);
 await db.query("INSERT INTO public.incidents(created_by,title,created_at) SELECT $1,'ordinary '||n,'2026-12-01'::timestamptz+n*interval '1 minute' FROM generate_series(1,205) n",[operator]);
 await db.query("INSERT INTO public.incidents(id,created_by,title,created_at) VALUES('20000000-0000-4000-8000-000000000001',$1,'Find me','2026-11-01')",[operator]);
 await db.query("INSERT INTO public.humanitarian_needs(incident_id,domain,title) VALUES('20000000-0000-4000-8000-000000000001','medical','Dialysis'),('20000000-0000-4000-8000-000000000001','food_water','Water')");
 await db.exec('SET ROLE authenticated');await identity(operator);
});
afterAll(()=>db.close());
async function identity(id:string){await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);}
it('filters beyond the first 200 rows before keyset pagination and leaves all needs available',async()=>{
 const result=await db.query("SELECT * FROM public.review_queue_ids($1::jsonb,NULL,100)",[JSON.stringify({q:'find',need:'medical'})]);
 expect(result.rows).toHaveLength(1);expect(result.rows[0]).toMatchObject({id:'20000000-0000-4000-8000-000000000001'});
 expect((await db.query("SELECT domain FROM public.humanitarian_needs WHERE incident_id='20000000-0000-4000-8000-000000000001' ORDER BY domain")).rows).toEqual([{domain:'food_water'},{domain:'medical'}]);
});
it('returns each same-timestamp row exactly once and enforces RLS for direct RPC callers',async()=>{
 const first=await db.query<any>("SELECT * FROM public.review_queue_ids('{}',NULL,100)");
 const last=first.rows.at(-1);const second=await db.query<any>("SELECT * FROM public.review_queue_ids('{}',$1::jsonb,100)",[JSON.stringify(last)]);
 expect(first.rows).toHaveLength(100);expect(second.rows).toHaveLength(100);expect(new Set([...first.rows,...second.rows].map(r=>r.id)).size).toBe(200);
 await identity(citizen);expect((await db.query("SELECT * FROM public.review_queue_ids('{}',NULL,100)")).rows).toEqual([]);await identity(operator);
});
it('requires an administrator and notes for waiting-policy changes, audits exports, and never dispatches',async()=>{
 await expect(db.query("SELECT public.save_review_waiting_policy($1::jsonb,'Checked rota')",[JSON.stringify({S0:10,S1:30,S2:60,S3:120,S4:240,unknown:60})])).rejects.toThrow(/FORBIDDEN/);
 await identity(admin);
 const value={S0:10,S1:30,S2:60,S3:120,S4:240,unknown:60};
 await expect(db.query("SELECT public.save_review_waiting_policy($1::jsonb,'')",[JSON.stringify(value)])).rejects.toThrow(/NOTES_REQUIRED/);
 await db.query("SELECT public.save_review_waiting_policy($1::jsonb,'Checked rota')",[JSON.stringify(value)]);
 await db.query("SELECT public.record_review_export('{\"status\":\"active\"}',5)");
 expect((await db.query("SELECT action FROM public.incident_audit_logs WHERE action IN ('waiting_policy_changed','queue_exported') ORDER BY action")).rows).toEqual([{action:'queue_exported'},{action:'waiting_policy_changed'}]);
 expect((await db.query("SELECT count(*)::int AS n FROM public.incidents WHERE escalated_at IS NOT NULL")).rows).toEqual([{n:0}]);
 await identity(operator);
});
it('rejects malformed direct RPC queries and audit scope values before they reach logs',async()=>{
 for(const value of [{q:3},{verified:'true'},{laneNeed:'Contact 9876543210'},{from:'2026-02-31'},{status:'contact@example.test'},{from:'2026-12-12',to:'2026-01-01'},{filter:null}]){
  await expect(db.query('SELECT * FROM public.review_queue_ids($1::jsonb,NULL,100)',[JSON.stringify(value)])).rejects.toThrow(/INVALID_QUEUE_QUERY/);
  await expect(db.query('SELECT public.record_review_export($1::jsonb,1)',[JSON.stringify(value)])).rejects.toThrow(/INVALID_QUEUE_QUERY/);
 }
 await expect(db.query("SELECT * FROM public.review_queue_ids('{}',$1::jsonb,100)",[JSON.stringify({id:'broken',status:'active',queue_rank:5,created_at:'2026-12-12T00:00:00Z'})])).rejects.toThrow(/INVALID_QUEUE_CURSOR/);
 await db.query("SELECT public.record_review_export('{\"q\":\"contact@example.test\",\"status\":\"active\"}',1)");
 expect(JSON.stringify((await db.query("SELECT detail FROM public.incident_audit_logs WHERE action='queue_exported'")).rows)).not.toContain('contact@example.test');
});
it('applies query membership to bounded ID revalidation after an incident is resolved',async()=>{
 await db.exec('RESET ROLE');await db.exec("UPDATE public.incidents SET status='resolved' WHERE id='20000000-0000-4000-8000-000000000001'");await db.exec('SET ROLE authenticated');await identity(operator);
 expect((await db.query("SELECT * FROM public.review_queue_ids('{\"status\":\"active\"}',NULL,100,ARRAY['20000000-0000-4000-8000-000000000001']::uuid[])")).rows).toEqual([]);
 expect((await db.query("SELECT * FROM public.review_queue_ids('{\"status\":\"resolved\"}',NULL,100,ARRAY['20000000-0000-4000-8000-000000000001']::uuid[])")).rows).toHaveLength(1);
});
