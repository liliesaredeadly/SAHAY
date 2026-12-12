import {PGlite} from '@electric-sql/pglite';
import {mkdtemp,mkdir,readFile,readdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {expect,it} from 'vitest';
import {createBackup,restoreBackup} from '../scripts/backup-archive.mjs';

it('recovers actual local database roles/RLS, exact evidence, queue, audit history and separate object bytes',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sahay-recovery-fixture-'));
 let source:PGlite|undefined=new PGlite(),restored:PGlite|undefined;
 const owner='30000000-0000-4000-8000-000000000001';
 try {
  await source.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for(const file of (await readdir('supabase/migrations')).filter(x=>x.endsWith('.sql')).sort())await source.exec(await readFile('supabase/migrations/'+file,'utf8'));
  await source.query('INSERT INTO auth.users(id) VALUES($1)',[owner]);
  await source.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)",[owner]);
  await source.exec('SET ROLE authenticated');
  const exact='  SYNTHETIC ONLY\r\nবাংলা मदद 💧 contact 9876543210  ';
  const receipt=(await source.query<{x:{report_id:string}}>("SELECT submit_report($1,'Synthetic school','web',$2) x",[exact,crypto.randomUUID()])).rows[0].x;
  await source.exec('RESET ROLE');
  const before=(await source.query('SELECT (SELECT count(*) FROM original_reports) reports,(SELECT count(*) FROM incident_audit_logs) audits,(SELECT count(*) FROM processing_jobs) jobs')).rows;
  const input=join(directory,'exports');await mkdir(join(input,'objects'),{recursive:true});
  const snapshot=await source.dumpDataDir('gzip');
  await writeFile(join(input,'database.pglite.tar.gz'),Buffer.from(await snapshot.arrayBuffer()));
  await writeFile(join(input,'objects','synthetic.bin'),'SYNTHETIC MEDIA BYTES');
  const key=randomBytes(32),archive=join(directory,'encrypted'),output=join(directory,'recovered');
  await createBackup(input,archive,key);await source.close();source=undefined;
  await restoreBackup(archive,output,key);
  restored=new PGlite({loadDataDir:new Blob([await readFile(join(output,'database.pglite.tar.gz'))])});
  expect((await restored.query('SELECT (SELECT count(*) FROM original_reports) reports,(SELECT count(*) FROM incident_audit_logs) audits,(SELECT count(*) FROM processing_jobs) jobs')).rows).toEqual(before);
  expect(await readFile(join(output,'objects','synthetic.bin'),'utf8')).toBe('SYNTHETIC MEDIA BYTES');
  await restored.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)",[owner]);
  await restored.exec('SET ROLE authenticated');
  expect((await restored.query<{x:{text:string}}>('SELECT read_private_report_source($1) x',[receipt.report_id])).rows[0].x.text).toBe(exact);
  await expect(restored.query('SELECT text FROM private_report_sources')).rejects.toThrow(/permission denied/);
  await restored.exec('RESET ROLE; SET ROLE anon');
  await expect(restored.query('SELECT * FROM original_reports')).rejects.toThrow(/permission denied/);
  key.fill(0);
 }finally{await source?.close();await restored?.close();await rm(directory,{recursive:true,force:true});}
},60_000);
