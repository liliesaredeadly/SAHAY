'use client';

import {useEffect,useRef,useState} from 'react';
import type {PendingReport} from '../reporting/offline-store';
import {makePacket,smsLimit,type DeliveryPass,type Fields} from './packet';

const receiptKey=(row:PendingReport)=>'sahay.hotspot.'+row.owner+'.'+row.id;
export function clearHotspotReceipts(owner:string,pending:PendingReport[]) {
  try {
    const keep=new Set(pending.map(receiptKey));
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('sahay.hotspot.'+owner+'.') && !keep.has(key)) localStorage.removeItem(key);
    }
  } catch { /* Private browsing can disable the optional receipt cache. */ }
}
export function FallbackActions({report,pass}:{report:PendingReport;pass:DeliveryPass|null}) {
  const [packet,setPacket]=useState('');
  const [smsConsent,setSmsConsent]=useState(false);
  const [replyConsent,setReplyConsent]=useState(false);
  const [replyPacket,setReplyPacket]=useState('');
  const [receipt,setReceipt]=useState('');
  const [error,setError]=useState('');
  const popup=useRef<Window|null>(null);
  const store=receiptKey(report);
  useEffect(()=>{
    try {setReceipt(localStorage.getItem(store) ?? '');} catch {}
  },[store]);
  useEffect(()=>{
    const listen=(event:MessageEvent)=>{
      if (!pass?.hotspot || !popup.current || event.origin!==pass.hotspot || event.source!==popup.current || !packet) return;
      if (event.data?.type==='sahay-hotspot-ready') popup.current.postMessage({type:'sahay-report',packet},pass.hotspot);
      if (event.data?.type==='sahay-hotspot-received' && event.data.id===report.id &&
          typeof event.data.receipt==='string' && /^[a-f0-9-]{36}$/.test(event.data.receipt)) {
        const token=event.data.receipt;
        setReceipt(token);
        try {localStorage.setItem(store,token);} catch {}
      }
    };
    window.addEventListener('message',listen);
    return ()=>window.removeEventListener('message',listen);
  },[pass,packet,store,report.id]);
  if (!pass || pass.owner!==report.owner || report.reportId) return null;
  const {text,reportedLocation,region,regionalLanguage}=report.source;
  async function prepare() {
    try {
      setError('');
      const source:Fields=[text,reportedLocation,region??null,regionalLanguage??null];
      if (report.remaining.length) source[4]=report.remaining.length;
      const [plain,withReply]=await Promise.all([makePacket(pass!,report.id,source),makePacket(pass!,report.id,source,true)]);
      setReplyPacket(withReply);
      setPacket(plain);
    } catch {setError('Reconnect to renew this device’s delivery pass, or write a report at the relief hotspot.');}
  }
  return <div>
    {receipt && <p role="status"><strong>Received by hotspot</strong> · Receipt {receipt}. The station will forward your report when it reconnects.</p>}
    {!packet ? <button type="button" onClick={()=>void prepare()}>Other ways to send</button> : <div>
      <p>Send the saved text, place and attachment count. Attachments stay on this device until an internet connection is available.</p>
      {pass.sms && (packet.length<=smsLimit ? <div>
        <label><input type="checkbox" checked={smsConsent} onChange={e=>{setSmsConsent(e.target.checked);if(!e.target.checked)setReplyConsent(false);}}/> Share my report text, place and account reference by SMS. Carrier charges may apply.</label>
        {smsConsent && <>
          {replyPacket.length<=smsLimit && <label><input type="checkbox" checked={replyConsent} onChange={e=>setReplyConsent(e.target.checked)}/> Send one SMS receipt to this phone when the control room receives the report.</label>}
          <p><a href={'sms:'+pass.sms+'?body='+encodeURIComponent(replyConsent?replyPacket:packet)}>Open SMS composer</a> · Review the message and press Send on your phone.</p>
          <details><summary>Copy into an empty draft</summary>
            <p>Address the message to {pass.sms} and paste the complete packet below.</p>
            <textarea aria-label="Message for SMS composer" readOnly value={replyConsent?replyPacket:packet}/>
          </details>
        </>}
      </div> : <p>This report exceeds the SMS limit. {pass.hotspot?'The hotspot can take the full text.':'It will sync when you reconnect.'}</p>)}
      {pass.hotspot && <div>
        <p>Join the relief station’s Wi-Fi, then open its form and enter the access code posted at the station.</p>
        <button type="button" onClick={()=>{
          popup.current=window.open(pass.hotspot!,'_blank');
          if (!popup.current) setError('Allow the hotspot window or visit the station address and paste your packet.');
        }}>Open relief hotspot</button>
        <details><summary>Transfer manually</summary>
          <p>Visit {pass.hotspot} on station Wi-Fi and paste this packet into “Saved phone report”. Keep the packet private.</p>
          <textarea aria-label="Saved report packet" readOnly value={packet}/>
        </details>
      </div>}
    </div>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
