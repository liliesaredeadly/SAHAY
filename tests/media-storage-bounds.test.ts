import {afterAll,beforeAll,expect,it} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';

let db:PGlite;
const owner=crypto.randomUUID();
async function identity(id=owner,role='authenticated') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);
  await db.exec('SET ROLE '+role);
}
async function rpc(name:string,args:unknown[]) {
  return (await db.query<{value:any}>(`SELECT ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args)).rows[0].value;
}
async function report(){return rpc('submit_report',['Synthetic source',null,'web',crypto.randomUUID()]);}
async function register(id:string){return rpc('register_media',[id,'video','exercise.mp4','video/mp4',25*1024*1024]);}
beforeAll(async()=>{
  db=new PGlite();await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort())await db.exec(await readFile(join('supabase/migrations',file),'utf8'));
  await db.query('INSERT INTO auth.users(id) VALUES($1)',[owner]);await identity();
},60_000);
afterAll(async()=>{await db?.close();});

it('keeps cancelled uploads charged until trusted deletion, preventing repeated raw storage allocation',async()=>{
  const source=await report();
  for(let n=0;n<4;n++){
    const asset=await register(source.report_id);
    await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,'{\"size\":26214400,\"mimetype\":\"video/mp4\"}')",[asset.storage_path]);
    await rpc('cancel_media',[asset.id]);
  }
  await expect(register(source.report_id)).rejects.toThrow(/MEDIA_(LIMIT|STORAGE_LIMIT)/);
  expect((await db.query('SELECT id FROM storage.objects')).rows).toHaveLength(4);
});

it('only frees cancelled capacity after trusted deletion and rejects delayed writes to a cancelled asset',async()=>{
  await expect(rpc('claim_cancelled_media_cleanup',[10])).rejects.toThrow(/permission denied/);
  await identity('','service_role');
  const claims=await rpc('claim_cancelled_media_cleanup',[10]);expect(claims).toHaveLength(4);
  expect(await rpc('finish_cancelled_media_cleanup',[claims[0].mediaId,claims[0].claim,true])).toBe(false);
  await identity();
  const next=await report();await expect(register(next.report_id)).rejects.toThrow(/MEDIA_STORAGE_LIMIT/);
  await expect(db.query("INSERT INTO storage.objects(bucket_id,name) VALUES('incident-media-raw',$1)",[claims[0].path+'-late'])).rejects.toThrow(/row.level security/);
  await identity('','service_role');
  await db.query("DELETE FROM storage.objects WHERE bucket_id='incident-media-raw' AND name=$1",[claims[1].path]);
  expect(await rpc('finish_cancelled_media_cleanup',[claims[1].mediaId,crypto.randomUUID(),true])).toBe(false);
  expect(await rpc('finish_cancelled_media_cleanup',[claims[1].mediaId,claims[1].claim,true])).toBe(true);
  await identity();
  await expect(db.query("INSERT INTO storage.objects(bucket_id,name) VALUES('incident-media-raw',$1)",[claims[1].path])).rejects.toThrow(/row.level security/);
  const replacement=await register(next.report_id);expect(replacement.id).toBeTruthy();
  await identity('','service_role');
  expect((await db.query('SELECT id FROM original_reports')).rows).toHaveLength(2);
});

it('never queues accepted evidence for cancellation cleanup',async()=>{
  const citizen=crypto.randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO auth.users(id) VALUES($1)',[citizen]);await identity(citizen);
  const source=await report(),asset=await register(source.report_id);
  await identity('','service_role');await db.query("UPDATE media_assets SET status='ready',processed_path='synthetic/ready.mp4' WHERE id=$1",[asset.id]);
  await identity(citizen);await expect(rpc('cancel_media',[asset.id])).rejects.toThrow(/MEDIA_ALREADY_PROCESSED/);
  await identity('','service_role');expect((await rpc('claim_cancelled_media_cleanup',[20])).some((r:any)=>r.mediaId===asset.id)).toBe(false);
});

it('cannot understate an upload size to bypass charged byte ceilings',async()=>{
  const citizen=crypto.randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO auth.users(id) VALUES($1)',[citizen]);await identity(citizen);
  const source=await report(),asset=await rpc('register_media',[source.report_id,'image','tiny.png','image/png',100]);
  expect(await rpc('media_upload_metadata_allowed',[asset.storage_path,{contentLength:100,mimetype:'image/png'}])).toBe(true);
  await expect(db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,'{\"size\":26214400,\"mimetype\":\"image/png\"}')",[asset.storage_path])).rejects.toThrow(/row.level security/);
  await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,'{\"size\":100,\"mimetype\":\"image/png\"}')",[asset.storage_path]);
});

it('shares the account admission rate budget for tiny media registrations',async()=>{
  const citizen=crypto.randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO auth.users(id) VALUES($1)',[citizen]);await identity(citizen);
  const source=await report();await db.exec('RESET ROLE');await db.query("UPDATE rate_limits SET count=19 WHERE user_id=$1 AND window_start=date_trunc('minute',now())",[citizen]);await identity(citizen);
  await rpc('register_media',[source.report_id,'image','first.png','image/png',1]);
  await expect(rpc('register_media',[source.report_id,'image','overflow.png','image/png',1])).rejects.toThrow(/RATE_LIMIT/);
});

it('retains an unobserved cancelled reservation when an empty deletion or delayed preflight cannot prove bytes were removed',async()=>{
  const citizen=crypto.randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO auth.users(id) VALUES($1)',[citizen]);await identity(citizen);
  const source=await report(),asset=await rpc('register_media',[source.report_id,'image','inflight.png','image/png',100]);
  expect(await rpc('media_object_allowed',['incident-media-raw',asset.storage_path,true,false])).toBe(true);
  expect(await rpc('media_upload_metadata_allowed',[asset.storage_path,{contentLength:100,mimetype:'image/png'}])).toBe(true);
  await rpc('cancel_media',[asset.id]);
  await expect(db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,'{\"size\":100,\"mimetype\":\"image/png\"}')",[asset.storage_path])).rejects.toThrow(/row.level security/);
  await identity('','service_role');const claim=(await rpc('claim_cancelled_media_cleanup',[20])).find((item:any)=>item.mediaId===asset.id);
  expect(claim).toBeTruthy();expect(await rpc('finish_cancelled_media_cleanup',[asset.id,claim.claim,true])).toBe(false);
});

it('shows held cancellation capacity only to authorized operators without revealing source identities or paths',async()=>{
  await identity();await expect(rpc('media_storage_overview',[])).rejects.toThrow(/FORBIDDEN/);
  const operator=crypto.randomUUID();await db.exec('RESET ROLE');await db.query('INSERT INTO auth.users(id) VALUES($1)',[operator]);await db.query("UPDATE profiles SET role='operator' WHERE id=$1",[operator]);await identity(operator);
  const overview=await rpc('media_storage_overview',[]);
  expect(overview.unconfirmedCancelled).toBeGreaterThanOrEqual(1);expect(overview.unconfirmedBytes).toBeGreaterThanOrEqual(100);
  expect(overview.globalLimitBytes).toBeGreaterThan(overview.chargedBytes);
  expect(JSON.stringify(overview)).not.toMatch(/source|filename|storage_path|[a-f0-9]{8}-[a-f0-9]{4}/);
});
