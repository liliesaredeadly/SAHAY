import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import pg from 'pg';
import {Database} from '../apps/api/src/db.ts';

// Use a disposable, empty local PostgreSQL cluster. Never initialize a supplied project.
const url = new URL(process.env.SAHAY_TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:55437/sahay_concurrency_test');
assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname) && url.pathname==='/sahay_concurrency_test',
  'Concurrency checks require a dedicated local sahay_concurrency_test database.');
const clients = [];
let reference;
async function connect() {
  const client = new pg.Client({connectionString:url.href,connectionTimeoutMillis:5000,statement_timeout:12000});
  await client.connect();
  clients.push(client);
  return client;
}
async function rpc(client,name,args) {
  const params=args.map((_,i)=>'$'+(i+1)).join(',');
  return (await client.query('SELECT public.'+name+'('+params+') AS result',args)).rows[0].result;
}
async function identity(client,id,role) {
  await client.query('RESET ROLE');
  await client.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);
  await client.query(role==='service_role'?'SET ROLE service_role':'SET ROLE authenticated');
}
async function expectBlockedThenRejected(observer,first,second,query,pattern) {
  // Observe an actual database lock wait before committing the winning transaction.
  const outcome=query.then(()=>null,error=>error);
  const deadline=Date.now()+5000;
  let blocked=false;
  while(!blocked && Date.now()<deadline){
    const row=await observer.query('SELECT $1::integer = ANY(pg_blocking_pids($2)) AS blocked',[first.processID,second.processID]);
    blocked=row.rows[0].blocked;
    if(!blocked)await wait(15);
  }
  await first.query('COMMIT');
  const error=await outcome;
  assert(blocked,'Expected the competing connection to wait on the first transaction');
  assert.match(error?.message ?? 'Unexpected success',pattern);
}
async function verifiedSource(client) {
  const receipt=await rpc(client,'submit_report',['Synthetic training report','Ward 4 school','web',randomUUID()]);
  const edited=await rpc(client,'review_incident',[receipt.incident_id,1,'edit',{
    severity:'S1',needs:[{domain:'medical',title:'Training medical need',urgency:'U1'}]
  },'Checked training source']);
  const verified=await rpc(client,'review_incident',[receipt.incident_id,edited.version,'confirm',{},'Training review complete']);
  const {rows}=await client.query('SELECT id FROM humanitarian_needs WHERE incident_id=$1',[verified.id]);
  return {id:verified.id,version:verified.version,need:rows[0].id};
}
try {
  const admin=await connect();
  reference=new Database({url:url.href});
  assert.equal((await reference.q('SHOW statement_timeout'))[0].statement_timeout,'10s',
    'The reference application must configure a server-side statement deadline.');
  const [{pid}]=await reference.q('SELECT pg_backend_pid() AS pid');
  const started=Date.now();
  await assert.rejects(reference.q('SELECT pg_sleep(30)'),error=>error.code==='57014'&&/statement timeout/i.test(error.message));
  assert(Date.now()-started<14_000,'The server must cancel the active query before the client fallback deadline.');
  const cancelled=(await admin.query('SELECT state FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0];
  assert(cancelled===undefined||cancelled.state==='idle','The cancelled statement must no longer be active; the pool may discard its failed connection.');
  assert.deepEqual(await reference.q('SELECT 42 AS recovered'),[{recovered:42}]);
  console.log('PASS reference database cancels active statements on the server and releases its connection');
  await assert.rejects(reference.tx(async()=>{
    await reference.q("SET LOCAL idle_in_transaction_session_timeout = '100ms'");
    await wait(200);
    await reference.q('SELECT 1');
  }),error=>error.code==='25P03'&&/idle-in-transaction timeout/i.test(error.message));
  assert.deepEqual(await reference.q('SELECT 43 AS recovered'),[{recovered:43}]);
  console.log('PASS terminated idle transactions fail safely and the reference pool remains usable');
  const [{pid:idlePid}]=await reference.q('SELECT pg_backend_pid() AS pid');
  await admin.query('SELECT pg_terminate_backend($1)',[idlePid]);
  await wait(100);
  assert.deepEqual(await reference.q('SELECT 44 AS recovered'),[{recovered:44}]);
  const closing=Date.now();
  await reference.close();reference=undefined;
  assert(Date.now()-closing<2000,'Closing the reference pool must not wait on terminated clients.');
  console.log('PASS idle connection loss does not crash the reference application or block pool shutdown');
  const empty=await admin.query("SELECT NOT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname IN ('public','auth','storage')) AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AS ok");
  assert(empty.rows[0].ok,'Use a fresh disposable cluster for this test.');
  await admin.query(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for(const file of (await readdir('supabase/migrations')).filter(name=>name.endsWith('.sql')).sort()){
    await admin.query(await readFile('supabase/migrations/'+file,'utf8'));
  }
  const first=await connect(), second=await connect();
  const users=[randomUUID(),randomUUID()];
  await admin.query('INSERT INTO auth.users(id) VALUES($1),($2)',users);
  await admin.query("UPDATE profiles SET role='operator' WHERE id IN ($1,$2)",users);
  await identity(first,users[0],'authenticated');
  await identity(second,users[1],'authenticated');
  const a=await verifiedSource(first),b=await verifiedSource(second);
  await first.query('BEGIN');
  const escalated=await rpc(first,'review_incident',[a.id,a.version,'escalate',{},'New evidence in the training exercise']);
  await expectBlockedThenRejected(admin,first,second,rpc(second,'review_incident',[a.id,a.version,'reject',{},'Conflicting training source']),/VERSION_CONFLICT/);
  console.log('PASS concurrent incident reviews preserve the winning version');

  const resource=await rpc(first,'record_resource_capacity',[null,null,{kind:'team',name:'Training team',needDomain:'medical',base:'Training site',unit:'team'},1,'Training inventory check']);
  const reserve=(client,incident,version)=>rpc(client,'review_incident',[incident.id,version,'approve_resource',{
    needId:incident.need,resourceId:resource.id,quantity:1
  },'Documented training approval']);
  await first.query('BEGIN');
  await reserve(first,a,escalated.version);
  await expectBlockedThenRejected(admin,first,second,reserve(second,b,b.version),/INSUFFICIENT_CAPACITY/);
  const stock=await admin.query('SELECT available,reserved FROM response_resources WHERE id=$1',[resource.id]);
  assert.deepEqual(stock.rows,[{available:0,reserved:1}]);
  assert.equal((await admin.query('SELECT id FROM response_reservations WHERE released_at IS NULL')).rowCount,1);
  console.log('PASS competing incidents cannot allocate the same final unit');

  await identity(first,'','service_role');
  await identity(second,'','service_role');
  await first.query('BEGIN');
  const firstJob=await rpc(first,'claim_processing_job',['concurrency-first']);
  const secondJob=await rpc(second,'claim_processing_job',['concurrency-second']);
  assert(firstJob && secondJob);
  assert.notEqual(firstJob.id,secondJob.id);
  await first.query('ROLLBACK');
  const replacement=await rpc(second,'claim_processing_job',['concurrency-recovery']);
  assert.equal(replacement.id,firstJob.id);
  console.log('PASS concurrent claims skip locked jobs and recover an uncommitted claim');
} finally {
  await reference?.close();
  await Promise.allSettled(clients.map(client=>client.end()));
}
