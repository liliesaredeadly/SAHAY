import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import type {SupabaseClient} from '@supabase/supabase-js';
import {sendNotification} from 'web-push';
import {readRainWarnings} from '../domains/weather/warnings';
import type {RainWarningResult,WeatherNotice} from '../domains/weather/types';
import {notificationConfig,supportedPushEndpoint} from '../domains/notifications/config';
import {observationCode,type createServiceObserver} from './service-observation';

interface Device {id:string;endpoint:string;keys:{auth:string;p256dh:string};}
interface Recipient {owner_id:string;version:string;state:string;district:string;language:string;sms_phone:string|null;devices:Device[];}
interface Alert {notice:WeatherNotice;title:string;body:string;deadline:number;cancel:boolean;hash:string;}
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const dateInIndia=(value:string)=>new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' IST';

export function deliverableAlerts(result:RainWarningResult,now=Date.now()):Alert[] {
  const items:Alert[]=[];
  for(const w of result.warnings) {
    const deadline=Date.parse(w.expiresAt);
    if(!Number.isFinite(deadline)||deadline<=now||Date.parse(w.effectiveAt)>now)continue;
    const title=w.headline.slice(0,100);
    const body=w.district+' · '+w.severity+' · '+w.issuer+' · Until '+dateInIndia(w.expiresAt)+'. '+w.instruction;
    const hash=digest(JSON.stringify([w.state,w.district,w.severity,w.headline,w.instruction,w.description,w.expiresAt,w.language]));
    items.push({notice:w,title,body,deadline,cancel:false,hash});
  }
  for(const c of result.cancellations) {
    const deadline=Date.parse(c.issuedAt)+24*3600_000;
    if(!Number.isFinite(deadline)||deadline<=now||Date.parse(c.issuedAt)>now)continue;
    items.push({notice:c,title:'Rain warning cancelled',body:result.district+' · '+c.issuer+' cancelled an earlier warning.',
      deadline,cancel:true,hash:digest('cancel:'+c.eventKey)});
  }
  return items.sort((a,b)=>Date.parse(a.notice.issuedAt)-Date.parse(b.notice.issuedAt));
}

async function notify(db:SupabaseClient,user:Recipient,alert:Alert,device:Device|null,env:NodeJS.ProcessEnv) {
  if(device && !supportedPushEndpoint(device.endpoint))return;
  const ttl=Math.min(3600,Math.floor((alert.deadline-Date.now())/1000));
  if(ttl<1)return;
  const {notice}=alert;
  const {data:claim,error}=await db.rpc('claim_weather_notice',{p_owner:user.owner_id,p_version:user.version,p_channel:device?.id??'sms',
    p_event:notice.eventKey,p_hash:alert.hash,p_issued:notice.issuedAt,p_cancel:alert.cancel,p_refs:notice.references,p_notice:notice.id});
  if(error)throw new Error('Weather delivery claim unavailable');
  if(!claim)return;
  let sent=false;
  try {
    if(device){
      const payload=JSON.stringify({owner:user.owner_id,state:user.state,district:user.district,eventKey:digest(notice.eventKey),title:alert.title,body:alert.body.slice(0,300),deadline:alert.deadline});
      await sendNotification({endpoint:device.endpoint,keys:device.keys},payload,{TTL:ttl,timeout:12_000,urgency:'high',
        vapidDetails:{subject:env.WEATHER_VAPID_SUBJECT!,publicKey:env.WEATHER_VAPID_PUBLIC!,privateKey:env.WEATHER_VAPID_PRIVATE!}});
    }else{
      const account=env.WEATHER_TWILIO_ACCOUNT!;
      const response=await fetch('https://api.twilio.com/2010-04-01/Accounts/'+account+'/Messages.json',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(12_000),headers:{Authorization:'Basic '+Buffer.from(account+':'+env.WEATHER_TWILIO_TOKEN).toString('base64')},
        body:new URLSearchParams({To:user.sms_phone!,MessagingServiceSid:env.WEATHER_TWILIO_SERVICE!,
          Body:'SAHAY · '+alert.title+'\n'+alert.body.slice(0,450)+'\n'+notice.sourceUrl,ValidityPeriod:String(Math.min(ttl,3600))})});
      if(!response.ok)throw new Error('SMS gateway unavailable');
    }
    sent=true;
  }catch(cause){
    if(device&&[404,410].includes(Number((cause as {statusCode?:number})?.statusCode))) {
      const {error} = await db.from('weather_devices').delete().eq('id',device.id).eq('owner_id',user.owner_id);
      if(error)throw new Error('Expired weather subscription cleanup unavailable');
    }else throw new Error('Weather notification unavailable');
  }finally{
    const {error:finishError}=await db.rpc('finish_weather_notice',{p_claim:claim,p_hash:alert.hash,p_issued:notice.issuedAt,p_sent:sent});
    if(finishError)throw new Error('Weather delivery acknowledgement unavailable');
  }
}

export async function weatherPass(db:SupabaseClient,signal:AbortSignal,env:NodeJS.ProcessEnv=process.env,observe?:ReturnType<typeof createServiceObserver>) {
  const config=notificationConfig(env);
  if(!config.pushPublicKey&&!config.smsAvailable)return;
  let cursor:string|null=null;
  const areas=new Map<string,Promise<RainWarningResult>>();
  let partialFailure=false;
  while(!signal.aborted) {
    const page=await db.rpc('weather_recipient_page',{p_after:cursor,p_limit:60}).abortSignal(signal);
    if(page.error)throw new Error('Weather subscriptions unavailable');
    const users=(page.data??[]) as Recipient[];
    for(let i=0;i<users.length&&!signal.aborted;i+=4){
      const batch=await Promise.allSettled(users.slice(i,i+4).map(async user=>{
        const devices:(Device|null)[]=config.pushPublicKey?[...user.devices]:[];
        if(config.smsAvailable&&user.sms_phone)devices.push(null);
        if(!devices.length)return;
        const key=JSON.stringify([user.state,user.district,user.language]);
        let feed=areas.get(key);
        if(!feed){feed=readRainWarnings({state:user.state,district:user.district,language:user.language})
          .then(async result=>{await observe?.('weather',true);return result;})
          .catch(async error=>{await observe?.('weather',false,observationCode(error));throw error;});areas.set(key,feed);}
        for(const alert of deliverableAlerts(await feed)){
          if(signal.aborted)return;
          const results=await Promise.allSettled(devices.map(d=>notify(db,user,alert,d,env)));
          if(results.some(r=>r.status==='rejected'))partialFailure=true;
        }
      }));
      if(batch.some(r=>r.status==='rejected'))partialFailure=true;
    }
    if(users.length<60)break;
    cursor=users[users.length-1].owner_id;
  }
  if(!signal.aborted) {
    const cutoff = new Date(Date.now()-60*86400_000).toISOString();
    const {error} = await db.from('weather_notice_state').delete().lt('touched_at',cutoff);
    if(error)throw new Error('Weather notification retention cleanup unavailable');
  }
  if(partialFailure)throw new Error('Some weather deliveries are pending');
}

export async function runWeatherNotifications(db:SupabaseClient,signal:AbortSignal,observe?:ReturnType<typeof createServiceObserver>) {
  const config=notificationConfig();
  if(!config.pushPublicKey&&!config.smsAvailable)return;
  let failed=false;
  while(!signal.aborted){
    try {await weatherPass(db,signal,process.env,observe);if(failed)console.info('Weather delivery recovered');failed=false;}
    catch {if(!failed&&!signal.aborted)console.error('Weather delivery check unavailable');failed=true;}
    await delay(180_000,undefined,{signal}).catch(()=>{});
  }
}
