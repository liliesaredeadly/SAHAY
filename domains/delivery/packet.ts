import {z} from 'zod';
import {isOutputLanguage, isRegion} from '../reporting/regions';
import {isDatabaseText} from '../../lib/security/database-text';

export const smsLimit = 600; // Conservative multipart limit for Unicode text and the report signature.
export const fields = z.tuple([
  z.string().max(12_000).refine(isDatabaseText), z.string().max(300).refine(isDatabaseText).nullable(),
  z.string().refine(isRegion).nullable(), z.string().refine(isOutputLanguage).nullable(), z.number().int().min(1).max(4).optional(),
]).refine(([text,place,,,count]) => Boolean(text.trim() || place?.trim() || count), 'Add a text observation, place or attachment count.');
export type Fields = z.infer<typeof fields>;
export interface DeliveryPass {owner:string; until:number; key:string; sms:string|null; hotspot:string|null}
export interface Packet {owner:string; id:string; until:number; tag:string; fields:Fields; requestReceipt:boolean}

function base64url(bytes:Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export function signedContent(owner:string, id:string, until:number, source:Fields,requestReceipt=false) {
  return [requestReceipt?'SAHAY1R':'SAHAY1',owner,id,until.toString(36),JSON.stringify(source)].join(' ');
}
export async function makePacket(pass:DeliveryPass, id:string, source:Fields,requestReceipt=false) {
  fields.parse(source);
  if (pass.until <= Math.floor(Date.now()/1000)) throw new Error('Reconnect to renew offline delivery on this device.');
  const raw = Uint8Array.from(atob(pass.key), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const content = signedContent(pass.owner,id,pass.until,source,requestReceipt);
  const tag = await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(content));
  return content.replace(' ',' '+base64url(new Uint8Array(tag).slice(0,16))+' ');
}
export function parsePacket(body:string):Packet {
  const match = /^SAHAY1(R?) ([A-Za-z0-9_-]{22}) ([a-f0-9-]{36}) ([a-f0-9-]{36}) ([0-9a-z]{1,8}) (\[[\s\S]*\])$/.exec(body);
  if (!match) throw new Error('Invalid delivery packet.');
  const [,reply,tag,owner,id,expiry,source] = match;
  return {tag,requestReceipt:reply==='R',owner:z.uuid().parse(owner),id:z.uuid().parse(id),until:parseInt(expiry,36),fields:fields.parse(JSON.parse(source))};
}
