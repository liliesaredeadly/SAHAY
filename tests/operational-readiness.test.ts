import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {afterAll,beforeAll,expect,it} from 'vitest';
const db=new PGlite();
const staff='20000000-0000-4000-8000-000000000001', citizen='20000000-0000-4000-8000-000000000002';
const worker='20000000-0000-4000-8000-000000000003';
async function identity(id:string,role='authenticated') {
  await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);
  await db.exec('SET ROLE '+role);
}
beforeAll(async()=>{
  await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for(const file of (await readdir('supabase/migrations')).filter(x=>x.endsWith('.sql')).sort())await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
  await db.query('INSERT INTO auth.users(id) VALUES($1),($2)',[staff,citizen]);
  await db.query("UPDATE profiles SET role='operator' WHERE id=$1",[staff]);
});
afterAll(()=>db.close());
async function overview(){await identity(staff);return (await db.query<{x:any}>('SELECT processing_overview() x')).rows[0].x;}
it('does not call unobserved provider/storage/weather services healthy',async()=>{
  const result=await overview();
  expect(result.readiness.services).toEqual(expect.arrayContaining([
    expect.objectContaining({service:'provider',status:'unknown',checkedAt:null}),
    expect.objectContaining({service:'storage',status:'unknown',checkedAt:null}),
    expect.objectContaining({service:'weather',status:'unknown',checkedAt:null}),
  ]));
  expect(result.readiness.budget.limit).toBeNull();
  expect(result.readiness.storage).toMatchObject({chargedBytes:0,chargedObjects:0,unconfirmedCancelled:0,globalLimitBytes:268435456});
});
it('uses fresh actual worker configuration and never raises or resets the shared budget',async()=>{
  await identity('','service_role');
  await db.query('SELECT note_worker_readiness($1,true,25,12,1)',[worker]);
  await db.exec('RESET ROLE');await db.exec("INSERT INTO ai_usage(id,count) VALUES('global',18) ON CONFLICT(id) DO UPDATE SET count=18");
  const first=await overview();expect(first.readiness.budget).toMatchObject({limit:25,remaining:7,exhausted:false,consistent:true});
  await db.exec('RESET ROLE');await db.exec("UPDATE ai_usage SET count=25 WHERE id='global'");
  expect((await overview()).readiness.budget).toMatchObject({remaining:0,exhausted:true});
  await db.exec('RESET ROLE');await db.exec("UPDATE worker_pulses SET seen_at=clock_timestamp()-interval '3 minutes'");
  expect((await overview()).readiness.budget.limit).toBeNull();
});
it('keeps service observations private, validated and time limited',async()=>{
  await identity(citizen);
  await expect(db.query("SELECT note_service_observation('storage',true,'OK')")).rejects.toThrow(/permission denied/);
  await expect(db.query('SELECT * FROM service_observations')).rejects.toThrow(/permission denied/);
  await identity('','service_role');
  await expect(db.query("SELECT note_service_observation('citizen-secret',true,'OK')")).rejects.toThrow(/INVALID/);
  await db.query("SELECT note_service_observation('storage',false,'HTTP_ERROR')");
  expect((await overview()).readiness.services.find((s:any)=>s.service==='storage')).toMatchObject({status:'unavailable',code:'HTTP_ERROR',failures:1});
  await db.exec('RESET ROLE');await db.exec("UPDATE service_observations SET checked_at=clock_timestamp()-interval '6 minutes'");
  expect((await overview()).readiness.services.find((s:any)=>s.service==='storage').status).toBe('unknown');
});
