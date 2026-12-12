import {createHmac} from 'node:crypto';
import {admit,boundedText,equalSecret,smsConfig,verifyPacket} from '../../../../domains/delivery/server';
import {smsLimit} from '../../../../domains/delivery/packet';
import {HttpError,route} from '../../../../lib/security/http';

export function POST(request:Request) {
  return route(async()=>{
    const config=smsConfig();
    if (!config) throw new HttpError(503,'SMS intake is unavailable.');
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') throw new HttpError(415,'Send a provider form.');
    const form=new URLSearchParams(await boundedText(request,16_384));
    const names=[...form.keys()].sort();
    if (new Set(names).size !== names.length) throw new HttpError(400,'Repeated form field.');
    const signature=createHmac('sha1',config.secret).update(config.url+names.map(name=>name+form.get(name)).join('')).digest('base64');
    if (!equalSecret(request.headers.get('x-twilio-signature') ?? '',signature) ||
       form.get('To')!==config.number || form.get('AccountSid')!==config.account) throw new HttpError(403,'Unverified SMS gateway.');
    const body=form.get('Body') ?? '';
    if (!/^SM[a-f0-9]{32}$/i.test(form.get('MessageSid') ?? '') || body.length>smsLimit) throw new HttpError(400,'Invalid incoming message.');
    const {owner,id,fields,requestReceipt}=verifyPacket(body);
    const canReply=requestReceipt && /^\+[1-9]\d{7,14}$/.test(form.get('From')??'');
    const receipt=await admit('sms',owner,id,fields,canReply);
    // Twilio routes this response back to the verified incoming message's sender.
    const response=canReply && receipt.reply ? '<Response><Message>SAHAY receipt '+receipt.report_id.slice(0,8).toUpperCase()+'</Message></Response>' : '<Response/>';
    return new Response(response,{headers:{'Content-Type':'text/xml','Cache-Control':'no-store'}});
  });
}
