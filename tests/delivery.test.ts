import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {createHmac,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makePacket,type Fields,parsePacket} from '../domains/delivery/packet';
import {issuePass,verifyPacket} from '../domains/delivery/server';
import {POST as incomingSms} from '../app/api/delivery/sms/route';
import {POST as receiveRelay} from '../app/api/delivery/hotspot/route';
import {RelayQueue} from '../services/relay-queue';
import {relayPortal} from '../services/relay-portal';

const dbRpc=vi.hoisted(()=>vi.fn());
vi.mock('../lib/supabase/admin',()=>({createAdmin:()=>({rpc:dbRpc})}));
const alice=randomUUID(),station=randomUUID(),token='ab'.repeat(32),twToken='cd'.repeat(16);
const source:Fields=['Synthetic school needs drinking water','Ward 4','BR','hi'];
const webhook='https://exercise.example/api/delivery/sms',account='AC'+'1'.repeat(32),number='+12025550198';
let db:PGlite,directory:string;
async function identity(id:string,role:'authenticated'|'service_role') {
  await db.exec('RESET ROLE');
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.role',$2,false)",[id,role]);
  await db.exec('SET ROLE '+role);
}
async function online(id:string,owner=alice) {
  await identity(owner,'authenticated');
  const row=await db.query<{value:{report_id:string}}>('SELECT submit_localized_report($1,$2,\'web\',$3,$4,$5) AS value',[source[0],source[1],id,source[2],source[3]]);
  return row.rows[0].value;
}
function sms(packet:string,secret=twToken,changes:Record<string,string>={}) {
  const form=new URLSearchParams({Body:packet,MessageSid:'SM'+'0'.repeat(32),AccountSid:account,To:number,From:'+12025550199',...changes});
  const sig=createHmac('sha1',secret).update(webhook+[...form.keys()].sort().map(k=>k+form.get(k)).join('')).digest('base64');
  return incomingSms(new Request(webhook,{method:'POST',headers:{'X-Twilio-Signature':sig,'Content-Type':'application/x-www-form-urlencoded'},body:form.toString()}));
}
function hotspot(input:unknown,key=token) {
  return receiveRelay(new Request('https://exercise.example/api/delivery/hotspot',{method:'POST',
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(input)}));
}
beforeAll(async()=>{
  for(const [name,value] of Object.entries({SAHAY_DELIVERY_SIGNING_KEY:'ef'.repeat(32),SAHAY_RELAY_TOKEN:token,SAHAY_RELAY_OWNER:station,
    SAHAY_RELAY_PUBLIC_ORIGIN:'https://station.example',SAHAY_TWILIO_AUTH_TOKEN:twToken,SAHAY_TWILIO_ACCOUNT_SID:account,SAHAY_TWILIO_WEBHOOK_URL:webhook,SAHAY_SMS_NUMBER:number})) vi.stubEnv(name,value);
  directory=await mkdtemp(join(tmpdir(),'sahay-relay-test-'));
  db=new PGlite();
  await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  for (const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort()) await db.exec(await readFile(join('supabase/migrations',file),'utf8'));
  await db.query('INSERT INTO auth.users(id) VALUES ($1),($2)',[alice,station]);
  dbRpc.mockImplementation(async(name,args)=>{
    expect(name).toBe('submit_delivery_report');
    await identity('','service_role');
    const param=['p_owner','p_key','p_channel','p_text','p_location','p_region','p_language','p_pending_count','p_request_sms_receipt'].map(k=>args[k]);
    const {rows}=await db.query<{value:{report_id:string;incident_id:string;reply:boolean}}>('SELECT submit_delivery_report($1,$2,$3,$4,$5,$6,$7,$8,$9) AS value',param);
    return {data:rows[0].value,error:null};
  });
},60_000);
afterAll(async()=>{
  vi.unstubAllEnvs();
  await db?.close();
  if(directory) await rm(directory,{recursive:true,force:true});
});
it('authenticates the carrier and the exact owner-scoped source before admitting a report; SMS, hotspot and internet retries share one receipt',async()=>{
  const pass=issuePass(alice)!;
  const id=randomUUID(),packet=await makePacket(pass,id,source);
  expect(parsePacket(packet)).toMatchObject({owner:alice,id,fields:source});
  expect((await sms(packet,'wrong')).status).toBe(403);
  expect((await sms(packet,twToken,{To:'+12025550197'})).status).toBe(403);
  expect((await sms(packet.replace(alice,station))).status).toBe(403);
  expect((await sms(packet.replace('school','shop'))).status).toBe(403);
  expect((await sms(packet.replace('SAHAY1 ','SAHAY1R '))).status).toBe(403);
  expect(()=>verifyPacket(packet,pass.until*1000+10)).toThrow(/expired/);
  expect((await hotspot({packet,receivedAt:Date.now()},'')).status).toBe(403);
  expect((await hotspot({owner:alice,id,fields:source})).status).toBe(400);
  expect((await hotspot({packet,receivedAt:Date.now()+3600_000})).status).toBe(400);
  expect(dbRpc).not.toHaveBeenCalled();
  for(let attempt=0;attempt<2;attempt++){
    const response=await sms(packet);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<Response/>');
  }
  const relay=await hotspot({packet,receivedAt:Date.now()});
  expect(relay.status).toBe(201);
  const ack=await relay.json();
  const requestReply=await makePacket(pass,id,source,true);
  expect(await (await sms(requestReply)).text()).toBe('<Response><Message>SAHAY receipt '+ack.report_id.slice(0,8).toUpperCase()+'</Message></Response>');
  expect(await (await sms(requestReply)).text()).toBe('<Response/>');
  expect((await online(id)).report_id).toBe(ack.report_id);
  expect((await online(id,station)).report_id).not.toBe(ack.report_id);
  await identity('','service_role');
  expect((await db.query('SELECT channel,language_region,regional_language,original_text FROM original_reports WHERE id=$1',[ack.report_id])).rows)
    .toEqual([{channel:'sms',language_region:'BR',regional_language:'hi',original_text:source[0]}]);
  expect((await db.query('SELECT id FROM processing_jobs WHERE report_id=$1',[ack.report_id])).rows).toHaveLength(1);
  const otherId=randomUUID(),web=await online(otherId);
  expect((await sms(await makePacket(pass,otherId,source))).status).toBe(200);
  expect((await online(otherId)).report_id).toBe(web.report_id);
  await expect(db.query("SELECT submit_delivery_report($1,$2,'hotspot','forged',null,null,null,0,true)",[station,randomUUID()])).rejects.toThrow(/permission denied/);
  await expect(db.query("SELECT admit_owned_report($1,$2,'hotspot','forged',null,null,null,0)",[station,randomUUID()])).rejects.toThrow(/permission denied/);
});
it('commits a walk-up form on disconnected disk, restarts, retries a lost central receipt and publishes the confirmed receipt',async()=>{
  const path=join(directory,'walk-up.sqlite'),origin='http://127.0.0.1:8787',access='synthetic-station-code';
  let queue=new RelayQueue(path,1);
  const app=await relayPortal(queue,{origin,access,dashboard:'https://exercise.example'});
  const id=randomUUID(),headers={host:'127.0.0.1:8787',origin,'content-type':'application/x-www-form-urlencoded'};
  const payload=new URLSearchParams({id,access,text:'Exercise well flooded; call 9876543210',place:'Ward 3'}).toString();
  const submit=(body=payload)=>app.inject({method:'POST',url:'/submit',headers,payload:body});
  try {
    expect((await app.inject({method:'GET',url:'/',headers})).body).toContain('Saved phone report');
    expect((await submit(payload.replace(access,'wrong'))).statusCode).toBe(403);
    expect((await app.inject({method:'POST',url:'/submit',headers:{...headers,origin:'https://outside.example'},payload})).statusCode).toBe(403);
    const saved=await submit();
    expect(saved.statusCode).toBe(201);
    const receipt=saved.body.match(/<code>([\da-f-]{36})<\/code>/)![1];
    expect((await submit()).body).toContain(receipt);
    expect((await submit(payload.replace('flooded','dry'))).statusCode).toBe(409);
    expect((await submit(payload.replace(id,randomUUID()))).statusCode).toBe(507);
    expect(queue.status(receipt)).toMatchObject({reportId:null});
    const time=Date.now();
    await queue.forward(async()=>{throw Error('no uplink');},time);
    await app.close();queue.close();queue=new RelayQueue(path,1);
    let central:string|undefined;
    await queue.forward(async body=>{
      const response=await hotspot(body);expect(response.status).toBe(201);
      central=(await response.json()).report_id;
      throw Error('reply interrupted after commit');
    },time+6000);
    expect(central).toBeTruthy();
    expect(queue.status(receipt).reportId).toBeNull();
    await queue.forward(async()=>Response.json({id:randomUUID(),report_id:central}),time+20_000);
    expect(queue.status(receipt).reportId).toBeNull();
    await queue.forward(body=>hotspot(body),time+50_000);
    expect(queue.status(receipt).reportId).toBe(central);
    await identity('','service_role');
    expect((await db.query('SELECT created_by,channel,original_text FROM original_reports WHERE idempotency_key=$1',[id])).rows)
      .toEqual([{created_by:station,channel:'hotspot',original_text:'Exercise well flooded; call [PHONE]'}]);
    const restored=await relayPortal(queue,{origin,access,dashboard:null});
    try {
      const status=await restored.inject({method:'POST',url:'/status',headers,payload:'receipt='+receipt});
      expect(status.body).toContain('Received by control room');expect(status.body).toContain(central);
    } finally {await restored.close();}
    await db.exec('RESET ROLE');
    await db.query("UPDATE profiles SET role='field_viewer' WHERE id=$1",[station]);
    await identity('','service_role');
    await expect(db.query("SELECT submit_delivery_report($1,$2,'walkup','test',null,null,null,0,false)",[station,randomUUID()]))
      .rejects.toThrow('FORBIDDEN_STATION_ACCOUNT');
  } finally {await app.close();queue.close();}
});
it('forwards an attachment-only signed report after an outage; the owner later attaches media to that same receipt',async()=>{
  const id=randomUUID(),pass=issuePass(alice)!;
  const packet=await makePacket(pass,id,['',null,null,null,2]);
  const queue=new RelayQueue(':memory:');
  try {
    const saved=queue.save({packet});
    expect(queue.save({packet})).toEqual(saved);
    expect(queue.status(saved.receipt).reportId).toBeNull();
    await queue.forward((body,receivedAt)=>hotspot({...body,receivedAt}));
    const central=queue.status(saved.receipt).reportId;
    expect(central).toBeTruthy();
    await identity(alice,'authenticated');
    const {rows}=await db.query<{value:{report_id:string;incident_id:string}}>("SELECT submit_localized_report('',null,'web',$1,null,null) AS value",[id]);
    expect(rows[0].value.report_id).toBe(central);
    await identity('','service_role');
    expect((await db.query('SELECT title FROM incidents WHERE id=$1',[rows[0].value.incident_id])).rows).toEqual([{title:'Media report awaiting upload'}]);
    await identity(alice,'authenticated');
    const uploadKey=randomUUID();
    const register=()=>db.query<{value:{id:string}}>("SELECT register_offline_media($1,'image','exercise.png','image/png',60,$2) AS value",[central,uploadKey]);
    const first=(await register()).rows[0].value;
    expect((await register()).rows[0].value.id).toBe(first.id);
    await identity('','service_role');
    expect((await db.query('SELECT id FROM media_assets WHERE report_id=$1',[central])).rows).toHaveLength(1);
  } finally {queue.close();}
});
it('hides unconfigured fallbacks and refuses an incomplete provider or relay configuration',async()=>{
  const previous=process.env.SAHAY_RELAY_TOKEN!;
  vi.stubEnv('SAHAY_TWILIO_AUTH_TOKEN','');vi.stubEnv('SAHAY_RELAY_TOKEN','');
  try {
    expect(issuePass(alice)).toBeNull();
    expect((await sms('synthetic')).status).toBe(503);
    expect((await hotspot({})).status).toBe(503);
  } finally {vi.stubEnv('SAHAY_TWILIO_AUTH_TOKEN',twToken);vi.stubEnv('SAHAY_RELAY_TOKEN',previous);}
});
