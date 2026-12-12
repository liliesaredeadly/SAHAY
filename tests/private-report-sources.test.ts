import {afterAll,beforeAll,expect,it} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {submitReport} from '../domains/reporting/intake';
import {reportInput} from '../domains/reporting/requests';
import type {SupabaseClient} from '@supabase/supabase-js';
let db:PGlite;
const citizen=crypto.randomUUID(),other=crypto.randomUUID(),operator=crypto.randomUUID(),viewer=crypto.randomUUID();
async function as(id=citizen,role='authenticated'){
  await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);await db.exec('SET ROLE '+role);
}
async function rpc(name:string,args:unknown[]){return (await db.query<{value:any}>(`SELECT ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args)).rows[0].value;}
const text='  নাম: আশা দাস; ফোন ৯৮৭৬৫ ৪৩২১০\r\n\r\nमदद चाहिए 👩🏽‍👧  ';
const place='  স্কুল; asha@example.test  ';
beforeAll(async()=>{
  db=new PGlite();await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort())await db.exec(await readFile(join('supabase/migrations',file),'utf8'));
  for(const id of [citizen,other,operator,viewer])await db.query('INSERT INTO auth.users(id) VALUES($1)',[id]);
  await db.query("UPDATE profiles SET role='operator' WHERE id=$1",[operator]);await db.query("UPDATE profiles SET role='field_viewer' WHERE id=$1",[viewer]);await as();
},60_000);
afterAll(async()=>{await db?.close();});
it('rejects a different exact source under the same receipt key, including a change hidden by masking',async()=>{
  const key=crypto.randomUUID();const args=[text,place,'web',key,'WB','bn'];
  const receipt=await rpc('submit_localized_report',args);
  expect(await rpc('submit_localized_report',args)).toEqual(receipt);
  await expect(rpc('submit_localized_report',[text.replace('৯৮৭৬৫','৯৮৭৬৬'),place,'web',key,'WB','bn'])).rejects.toThrow(/SUBMISSION_KEY_CONFLICT/);
  await expect(rpc('submit_localized_report',[text,place+' ','web',key,'WB','bn'])).rejects.toThrow(/SUBMISSION_KEY_CONFLICT/);
});

it('retains exact received Unicode and whitespace privately while ordinary records, worker input and audit remain masked',async()=>{
  const adapter={rpc:async(name:string,args:Record<string,unknown>)=>{
    const order=['p_text','p_location','p_channel','p_idempotency_key','p_region','p_regional_language'];
    return {data:await rpc(name,order.map(k=>args[k])),error:null};
  }} as unknown as SupabaseClient;
  const created=await submitReport(adapter,reportInput.parse({text,reportedLocation:place,region:'WB',regionalLanguage:'bn',idempotencyKey:crypto.randomUUID()}));
  const original=await rpc('read_private_report_source',[created.report_id]);
  expect(original).toMatchObject({available:true,text,reportedLocation:place,version:1,attachments:[]});
  expect(original.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  const ordinary=(await db.query('SELECT original_text,reported_location FROM original_reports WHERE id=$1',[created.report_id])).rows;
  expect(JSON.stringify(ordinary)).not.toMatch(/আশা দাস|৯৮৭৬৫|asha@example/);
  await expect(db.query('SELECT * FROM private_report_sources')).rejects.toThrow(/permission denied/);
  await as('','service_role');await expect(db.query('SELECT * FROM private_report_sources')).rejects.toThrow(/permission denied/);
  const job=await rpc('claim_processing_job',['fixture-private-source']);
  expect(JSON.stringify(job.report)).not.toMatch(/আশা দাস|৯৮৭৬৫|asha@example/);
  await as(operator);const audit=(await db.query("SELECT detail,notes FROM incident_audit_logs WHERE action='private_source_read'")).rows;
  expect(audit.length).toBeGreaterThan(0);expect(JSON.stringify(audit)).not.toMatch(/আশা দাস|৯৮৭৬৫|asha@example/);
  await db.exec('RESET ROLE');await expect(db.query("UPDATE private_report_sources SET text='replacement' WHERE report_id=$1",[created.report_id])).rejects.toThrow(/IMMUTABLE_PRIVATE_SOURCE/);
  await as();
});

it('audits explicit owner, operator and administrator reads while denying strangers and field viewers including their own report',async()=>{
  const created=await rpc('submit_report',[text,place,'web',crypto.randomUUID()]);
  await as(other);await expect(rpc('read_private_report_source',[created.report_id])).rejects.toThrow(/FORBIDDEN/);
  await as(viewer);await expect(rpc('read_private_report_source',[created.report_id])).rejects.toThrow(/FORBIDDEN/);
  const own=await rpc('submit_report',['Field viewer private source',null,'web',crypto.randomUUID()]);
  await expect(rpc('read_private_report_source',[own.report_id])).rejects.toThrow(/FORBIDDEN/);
  await as(operator);expect((await rpc('read_private_report_source',[created.report_id])).text).toBe(text);
  await db.exec('RESET ROLE');await db.query("UPDATE profiles SET role='administrator' WHERE id=$1",[operator]);await as(operator);
  expect((await rpc('read_private_report_source',[created.report_id])).text).toBe(text);
  expect((await db.query("SELECT id FROM incident_audit_logs WHERE incident_id=$1 AND action='private_source_read'",[created.incident_id])).rows).toHaveLength(2);
  await as();
});

it('keeps cross-transport and media-only retries equivalent without accepting semantic channel or locale changes',async()=>{
  const key=crypto.randomUUID();await as('','service_role');
  const receipt=await rpc('submit_delivery_report',[citizen,key,'hotspot','',null,null,null,2,false]);
  await as();expect((await rpc('submit_localized_report',['',null,'web',key,null,null])).report_id).toBe(receipt.report_id);
  await expect(rpc('submit_localized_report',['',null,'simulation',key,null,null])).rejects.toThrow(/SUBMISSION_KEY_CONFLICT/);
  await expect(rpc('submit_localized_report',['',null,'web',key,'WB','bn'])).rejects.toThrow(/SUBMISSION_KEY_CONFLICT/);
});

it('preserves original attachment metadata and compares replays against it after processing changes the masked media row',async()=>{
  const created=await rpc('submit_report',['Synthetic attachment',null,'web',crypto.randomUUID()]),key=crypto.randomUUID();
  const args=[created.report_id,'image','  contact_9876543210.png','image/png',1000,key];
  const first=await rpc('register_offline_media',args);
  await expect(rpc('register_offline_media',[created.report_id,'image','  contact_9876543211.png','image/png',1000,key])).rejects.toThrow(/SUBMISSION_KEY_CONFLICT/);
  await as('','service_role');await db.query("UPDATE media_assets SET bytes=500,mime='image/jpeg',status='ready',uploaded_at=now() WHERE id=$1",[first.id]);
  await as();expect((await rpc('register_offline_media',args)).id).toBe(first.id);
  const original=await rpc('read_private_report_source',[created.report_id]);
  expect(original.attachments).toEqual([{id:first.id,filename:'  contact_9876543210.png',kind:'image',mime:'image/png',bytes:1000}]);
  expect((await db.query<{filename:string}>('SELECT filename FROM media_assets WHERE id=$1',[first.id])).rows[0].filename).not.toContain('9876543210');
});

it('does not invent an exact original for historical masked records or silently acknowledge an unverifiable replay',async()=>{
  const key=crypto.randomUUID(),created=await rpc('submit_report',['Legacy masked [PHONE]',null,'web',key]);
  await db.exec('RESET ROLE');await db.query('DELETE FROM private_report_sources WHERE report_id=$1',[created.report_id]);await as();
  expect(await rpc('read_private_report_source',[created.report_id])).toMatchObject({available:false});
  await expect(rpc('submit_report',['Legacy masked 9876543210',null,'web',key])).rejects.toThrow(/SOURCE_REPLAY_UNVERIFIABLE/);
  expect((await db.query('SELECT id FROM original_reports WHERE idempotency_key=$1',[key])).rows).toHaveLength(1);
});
