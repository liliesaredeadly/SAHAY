import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {createInterface} from 'node:readline';
import {RelayQueue} from '../services/relay-queue';
import {relayPortal,safeOrigin} from '../services/relay-portal';
import {parsePacket} from '../domains/delivery/packet';

process.umask(0o077);
const demo=process.argv.includes('--local-demo');
const port=Number(process.env.SAHAY_RELAY_PORT||8787);
if (!Number.isInteger(port) || port<=0 || port>65535) throw new Error('Choose a valid local relay port.');
const origin=demo ? 'http://127.0.0.1:'+port : safeOrigin(process.env.SAHAY_RELAY_PUBLIC_ORIGIN||'');
const access=demo ? randomBytes(12).toString('hex') : process.env.SAHAY_RELAY_ACCESS_CODE||'';
const path=demo ? join(await mkdtemp(join(tmpdir(),'sahay-station-')),'exercise.sqlite') : process.env.SAHAY_RELAY_DB_PATH;
if (!path || !isAbsolute(path)) throw new Error('Set an absolute database path on persistent private station storage.');
const upstream=demo ? null : safeOrigin(process.env.SAHAY_CONTROL_ROOM_ORIGIN||'')+'/api/delivery/hotspot';
const token=demo ? '' : process.env.SAHAY_RELAY_TOKEN;
if (!demo && !/^[a-f0-9]{64}$/i.test(token||'')) throw new Error('Set a private 32-byte hex forwarding token.');
const db=new RelayQueue(path);
if (!demo && process.argv.includes('--retry-held')) console.log('Held deliveries scheduled for retry:',db.retryHeld());
const app=await relayPortal(db,{origin,dashboard:demo?null:process.env.SAHAY_DASHBOARD_ORIGIN||null,access,demo});
let connected=false;
const exerciseReceipts=new Map<string,string>();
function forward() {
  return db.forward(async(envelope,receivedAt)=>{
    if (demo) {
      if (!connected) throw new Error('Synthetic outage');
      const id='packet' in envelope ? parsePacket(envelope.packet).id : envelope.id;
      const report_id=exerciseReceipts.get(id)??randomUUID();
      exerciseReceipts.set(id,report_id);
      return Response.json({id,report_id},{status:201});
    }
    return fetch(upstream!,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify('packet' in envelope ? {...envelope,receivedAt}:envelope)});
  });
}
await app.listen({host:'127.0.0.1',port});
console.log('Relief station ready at '+origin);
if (demo) {
  console.log('Synthetic exercise. Station access code: '+access+'\nForwarding is offline. Type online to reconnect, or offline to pause again.');
  createInterface({input:process.stdin}).on('line',line=>{
    if (['online','offline'].includes(line.trim())) {connected=line.trim()==='online';console.log('Exercise forwarding '+(connected?'online':'offline'));}
  });
}
let stopping=false;
let cycle:ReturnType<typeof setTimeout>;
let current:Promise<void>;
function schedule() {
  current=forward().catch(()=>{console.error('Local forwarding requires operator attention.');}).finally(()=>{
    if (!stopping) cycle=setTimeout(schedule,5000);
  });
}
schedule();
async function stop() {
  if (stopping) return;
  stopping=true;clearTimeout(cycle);
  await app.close();await current;db.close();
  process.exit(0);
}
process.on('SIGTERM',()=>void stop());
process.on('SIGINT',()=>void stop());
