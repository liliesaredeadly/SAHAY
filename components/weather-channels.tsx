'use client';

import {useEffect,useState} from 'react';
import {createClient} from '../lib/supabase/browser';
import {bindNotificationOwner} from '../domains/notifications/device';

export interface ChannelConfig {pushPublicKey:string|null;smsAvailable:boolean;geocodingAvailable:boolean;}
export function WeatherChannels({owner,config}:{owner:string;config:ChannelConfig}) {
  const [push,setPush]=useState(false),[sms,setSms]=useState(false),[busy,setBusy]=useState(false);
  const [phone,setPhone]=useState(''),[code,setCode]=useState(''),[step,setStep]=useState<'idle'|'phone'|'code'>('idle');
  const [message,setMessage]=useState('');
  useEffect(()=>{
    let active=true;
    void (async()=>{
      try {
        const reg=await navigator.serviceWorker?.getRegistration('/citizen');
        const device=await reg?.pushManager?.getSubscription();
        const {data}=await createClient().rpc('weather_channel_status',{p_endpoint:device?.endpoint??''});
        if(active&&data){setPush(Boolean(data.push));setSms(Boolean(data.sms));}
      }catch{}
    })();
    return ()=>{active=false;};
  },[owner]);
  async function act(run:()=>Promise<void>) {
    setBusy(true);setMessage('');
    try{await run();}catch(cause){setMessage(cause instanceof Error?cause.message:'Could not change this setting. Try again.');}
    finally{setBusy(false);}
  }
  async function togglePush(){
    if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))throw new Error('This browser does not support push here. On iPhone, add SAHAY to the Home Screen and open it there.');
    if(!push&&await Notification.requestPermission()!=='granted')throw new Error('Allow notifications in your browser settings to receive rain alerts.');
    await navigator.serviceWorker.register('/citizen/offline-worker',{scope:'/citizen'});
    const reg=await navigator.serviceWorker.ready;
    let subscription=await reg.pushManager.getSubscription();
    if(push) {
      if(subscription) {
        const {error}=await createClient().rpc('set_weather_device',{p_endpoint:subscription.endpoint,p_keys:null});
        if(error)throw new Error('Could not turn off notifications. Try again.');
        await subscription.unsubscribe();
      }
      setPush(false);return;
    }
    if(!config.pushPublicKey)throw new Error('The workspace has not enabled push delivery.');
    if(!subscription){
      const key=Uint8Array.from(atob(config.pushPublicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
      subscription=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    }
    const {error}=await createClient().rpc('set_weather_device',{p_endpoint:subscription.endpoint,p_keys:subscription.toJSON().keys});
    if(error){await subscription.unsubscribe();throw new Error('Could not register this device for alerts. Try again.');}
    await bindNotificationOwner(owner);setPush(true);
  }
  async function changeSms(enabled:boolean){
    const {error}=await createClient().rpc('set_weather_sms',{p_enabled:enabled});
    if(error?.message.includes('VERIFY_PHONE_FIRST')){setStep('phone');return;}
    if(error)throw new Error('Could not change weather SMS settings. Try again.');
    setSms(enabled);setStep('idle');setPhone('');setCode('');
  }
  async function verify(){
    if(step==='phone'){
      if(!/^\+[1-9]\d{7,14}$/.test(phone))throw new Error('Enter your mobile number with its country code.');
      const {error}=await createClient().auth.updateUser({phone});
      if(error)throw new Error('Verification text could not be sent. Check the number and SMS setup.');
      setStep('code');return;
    }
    const {error}=await createClient().auth.verifyOtp({phone,token:code.trim(),type:'phone_change'});
    if(error)throw new Error('The verification code was declined or expired.');
    await changeSms(true);
  }
  return <details className="weather-channels"><summary>Notification settings</summary>
    <div className="area-actions">
      <button type="button" disabled={busy||(!config.pushPublicKey&&!push)} onClick={()=>void act(togglePush)}>{push?'Turn off device notifications':'Enable device notifications'}</button>
      <button type="button" disabled={busy||(!config.smsAvailable&&!sms)} onClick={()=>void act(()=>changeSms(!sms))}>{sms?'Turn off weather SMS':'Enable weather SMS'}</button>
    </div>
    {(!config.pushPublicKey||!config.smsAvailable)&&<small>Delivery options become available when the workspace connects the corresponding service.</small>}
    {step!=='idle'&&<form onSubmit={e=>{e.preventDefault();void act(verify);}}>
      {step==='phone'?<label>Verify a mobile number on your SAHAY account for weather SMS
        <input type="tel" autoComplete="tel" required placeholder="+91…" value={phone} onChange={e=>setPhone(e.target.value)}/></label>:
        <label>Verification code<input inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={e=>setCode(e.target.value)}/></label>}
      <div className="area-actions"><button disabled={busy}>{step==='phone'?'Text me a verification code':'Verify and enable SMS'}</button>
        <button type="button" disabled={busy} onClick={()=>{setStep('idle');setPhone('');setCode('');}}>Cancel</button></div>
    </form>}
    {message&&<p role="status">{message}</p>}
  </details>;
}
