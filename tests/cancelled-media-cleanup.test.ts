import {afterAll,beforeAll,expect,it} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import type {SupabaseClient} from '@supabase/supabase-js';
import {cleanupCancelledMedia} from '../services/cancelled-media-cleanup';

let db:PGlite;
const owner=crypto.randomUUID();
async function as(id=owner,role='authenticated'){
  await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);await db.exec('SET ROLE '+role);
}
async function rpc(name:string,args:unknown[]){return (await db.query<{value:any}>(`SELECT ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args)).rows[0].value;}
function clientWithRemove(remove:(bucket:string,paths:string[])=>Promise<{error:unknown;data?:unknown}>) {
  return {rpc:(name:string,args:Record<string,unknown>)=>({abortSignal:async()=>{
    await as('','service_role');
    const values=name==='claim_cancelled_media_cleanup'?[args.p_limit]:[args.p_media_id,args.p_claim,args.p_deleted];
    return {data:await rpc(name,values),error:null};
  }}),storage:{from:(bucket:string)=>({remove:(paths:string[])=>remove(bucket,paths)})}} as unknown as SupabaseClient;
}
beforeAll(async()=>{
  db=new PGlite();await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort())await db.exec(await readFile(join('supabase/migrations',file),'utf8'));
  await db.query('INSERT INTO auth.users(id) VALUES($1)',[owner]);await as();
},60_000);
afterAll(async()=>{await db?.close();});

it('keeps source and reserved capacity after a failed API delete and releases only the cancelled object after a successful retry',async()=>{
  const report=await rpc('submit_report',['Synthetic preserved source',null,'web',crypto.randomUUID()]);
  const cancelled=await rpc('register_media',[report.report_id,'image','cancel.png','image/png',100]);
  const retained=await rpc('register_media',[report.report_id,'image','keep.png','image/png',100]);
  for(const asset of [cancelled,retained])await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,'{\"size\":100,\"mimetype\":\"image/png\"}')",[asset.storage_path]);
  await rpc('cancel_media',[cancelled.id]);
  let fail=true;
  const client=clientWithRemove(async(bucket,paths)=>{
    if(bucket!=='incident-media-raw'||paths[0]!==cancelled.storage_path)throw new Error('Unexpected cleanup target');
    if(fail)return {error:{message:'Synthetic storage outage'}};
    await db.query('DELETE FROM storage.objects WHERE bucket_id=$1 AND name=$2',[bucket,paths[0]]);
    return {error:null};
  });
  const signal=new AbortController().signal;
  await cleanupCancelledMedia(client,signal);
  await db.exec('RESET ROLE');
  expect((await db.query('SELECT cleared_at FROM media_storage_reservations WHERE media_id=$1',[cancelled.id])).rows).toEqual([{cleared_at:null}]);
  expect((await db.query('SELECT id FROM storage.objects')).rows).toHaveLength(2);
  await db.query("UPDATE media_storage_reservations SET cleanup_lease_until=now()-interval '1 second' WHERE media_id=$1",[cancelled.id]);
  fail=false;await cleanupCancelledMedia(client,signal);await db.exec('RESET ROLE');
  expect((await db.query('SELECT cleared_at IS NOT NULL AS cleared FROM media_storage_reservations WHERE media_id=$1',[cancelled.id])).rows).toEqual([{cleared:true}]);
  expect((await db.query('SELECT name FROM storage.objects')).rows).toEqual([{name:retained.storage_path}]);
  expect((await db.query('SELECT original_text FROM original_reports WHERE id=$1',[report.report_id])).rows).toEqual([{original_text:'Synthetic preserved source'}]);
});

it('recovers a lost API deletion acknowledgement only for a durably observed object',async()=>{
  await as();const report=await rpc('submit_report',['Synthetic lost deletion acknowledgement',null,'web',crypto.randomUUID()]);
  const asset=await rpc('register_media',[report.report_id,'image','observed.png','image/png',100]);
  await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,'{\"size\":100,\"mimetype\":\"image/png\"}')",[asset.storage_path]);
  await rpc('cancel_media',[asset.id]);let lose=true;
  const client=clientWithRemove(async(bucket,paths)=>{
    await db.query('DELETE FROM storage.objects WHERE bucket_id=$1 AND name=$2',[bucket,paths[0]]);
    if(lose){lose=false;throw new Error('Synthetic lost delete acknowledgement');}
    return {data:[],error:null};
  });
  await cleanupCancelledMedia(client,new AbortController().signal);await db.exec('RESET ROLE');
  expect((await db.query('SELECT object_observed,cleared_at FROM media_storage_reservations WHERE media_id=$1',[asset.id])).rows).toEqual([{object_observed:true,cleared_at:null}]);
  await db.query("UPDATE media_storage_reservations SET cleanup_lease_until=now()-interval '1 second' WHERE media_id=$1",[asset.id]);
  await cleanupCancelledMedia(client,new AbortController().signal);await db.exec('RESET ROLE');
  expect((await db.query('SELECT cleared_at IS NOT NULL AS cleared FROM media_storage_reservations WHERE media_id=$1',[asset.id])).rows).toEqual([{cleared:true}]);
});

it('retains capacity when the API successfully deletes no previously observed object',async()=>{
  await as();const report=await rpc('submit_report',['Synthetic in-flight cancellation',null,'web',crypto.randomUUID()]);
  const asset=await rpc('register_media',[report.report_id,'image','inflight.png','image/png',100]);await rpc('cancel_media',[asset.id]);
  const client=clientWithRemove(async()=>({data:[],error:null}));
  await cleanupCancelledMedia(client,new AbortController().signal);await db.exec('RESET ROLE');
  expect((await db.query('SELECT object_observed,cleared_at FROM media_storage_reservations WHERE media_id=$1',[asset.id])).rows).toEqual([{object_observed:false,cleared_at:null}]);
});
