import 'server-only';
import {createHash, createHmac, timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {createAdmin} from '../../lib/supabase/admin';
import {dbError, HttpError} from '../../lib/security/http';
import {parsePacket, signedContent, type DeliveryPass, type Fields} from './packet';

const month = 30*24*60*60;
const strong = (s:string|undefined) => Boolean(s && /^[a-fA-F0-9]{64}$/.test(s));
export const equalSecret = (a:string,b:string) => timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());

export function configuredOrigin(value:string|undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)) ? url.origin : null;
  } catch {return null;}
}
export function smsConfig() {
  const url = process.env.SAHAY_TWILIO_WEBHOOK_URL, number = process.env.SAHAY_SMS_NUMBER;
  const secret = process.env.SAHAY_TWILIO_AUTH_TOKEN, account = process.env.SAHAY_TWILIO_ACCOUNT_SID;
  if (!url || !number || !/^\+[1-9]\d{7,14}$/.test(number) || !secret || !/^[a-f0-9]{32}$/i.test(secret)
    || !account || !/^AC[a-f0-9]{32}$/i.test(account)) return null;
  try {if (new URL(url).origin+'/api/delivery/sms' !== url || !url.startsWith('https://')) return null;} catch {return null;}
  return {url,number,secret,account};
}
export function relayConfig() {
  const token = process.env.SAHAY_RELAY_TOKEN, owner = process.env.SAHAY_RELAY_OWNER;
  if (!strong(token) || !z.uuid().safeParse(owner).success) return null;
  return {token:token!,owner:owner!};
}
function signingKey(owner:string,until:number) {
  const master = process.env.SAHAY_DELIVERY_SIGNING_KEY;
  if (!strong(master)) throw new HttpError(503,'Offline account delivery is unavailable.');
  return createHmac('sha256',Buffer.from(master!,'hex')).update('SAHAY pass v1\n'+owner+'\n'+until).digest();
}
export function issuePass(owner:string):DeliveryPass|null {
  if (!strong(process.env.SAHAY_DELIVERY_SIGNING_KEY)) return null;
  const sms = smsConfig()?.number ?? null;
  const hotspot = relayConfig() ? configuredOrigin(process.env.SAHAY_RELAY_PUBLIC_ORIGIN) : null;
  if (!sms && !hotspot) return null;
  const until = Math.floor(Date.now()/1000)+month;
  return {owner,until,key:signingKey(owner,until).toString('base64'),sms,hotspot};
}
export function verifyPacket(body:string,receivedAt=Date.now()) {
  let packet;
  try {packet=parsePacket(body);} catch {throw new HttpError(400,'Unrecognized report format.');}
  const {owner,id,until,tag,fields} = packet;
  const now = Math.floor(receivedAt/1000);
  if (until<=now || until>now+month+60) throw new HttpError(403,'Offline delivery pass expired or invalid.');
  const expected = createHmac('sha256',signingKey(owner,until)).update(signedContent(owner,id,until,fields,packet.requestReceipt)).digest().subarray(0,16).toString('base64url');
  if (!equalSecret(tag,expected)) throw new HttpError(403,'Invalid report signature.');
  return packet;
}
export async function admit(channel:'sms'|'hotspot'|'walkup',owner:string,id:string,[text,location,region,language,count]:Fields,requestReceipt=false) {
  const {data,error} = await createAdmin().rpc('submit_delivery_report',{
    p_owner:owner,p_key:id,p_channel:channel,p_text:text,p_location:location,p_region:region,p_language:language,p_pending_count:count??0,p_request_sms_receipt:requestReceipt,
  });
  dbError(error);
  return {id,report_id:z.uuid().parse(data?.report_id),reply:data?.reply===true};
}
export async function boundedText(request:Request,limit:number) {
  if (Number(request.headers.get('content-length')) > limit) throw new HttpError(413,'Delivery exceeds the size limit.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400,'Missing delivery.');
  let size=0;
  const chunks:Uint8Array[]=[];
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>limit) {void reader.cancel().catch(()=>{});throw new HttpError(413,'Delivery exceeds the size limit.');}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  try {return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));}
  catch {throw new HttpError(400,'Invalid delivery encoding.');}
}
