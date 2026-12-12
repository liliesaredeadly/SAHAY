import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import {z} from 'zod';
import {RelayError,RelayQueue} from './relay-queue';

const escape=(value:string)=>value.replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]!));
export function safeOrigin(value:string) {
  const url=new URL(value);
  if (url.username || url.password || url.pathname!=='/' || url.search || url.hash ||
      (url.protocol!=='https:' && !(url.protocol==='http:' && ['127.0.0.1','localhost'].includes(url.hostname)))) {
    throw new Error('Use an HTTPS origin or HTTP loopback.');
  }
  return url.origin;
}
export async function relayPortal(queue:RelayQueue,config:{origin:string;dashboard:string|null;access:string;demo?:boolean}) {
  const origin=safeOrigin(config.origin), host=new URL(origin).host;
  const dashboard=config.dashboard && safeOrigin(config.dashboard);
  if (config.access.length<12 || config.access.length>128) throw new Error('Set a station access code of 12 to 128 characters.');
  const accessHash=createHash('sha256').update(config.access).digest();
  const app=Fastify({logger:false,bodyLimit:128*1024,requestTimeout:15_000});
  await app.register(rateLimit,{max:60,timeWindow:'1 minute'});
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_request,body,done)=>{
    const form=new URLSearchParams(String(body));
    done(null,Object.fromEntries(form));
  });
  app.addHook('onRequest',async(request,reply)=>{
    if (request.headers.host!==host || (request.method==='POST' && request.headers.origin!==origin)) {
      return reply.code(403).send('Open the form at the posted station address.');
    }
    reply.header('Cache-Control','private, no-store').header('Referrer-Policy','same-origin').header('X-Content-Type-Options','nosniff');
  });
  app.addHook('onSend',async(_request,reply,payload)=>{
    if (!reply.hasHeader('Content-Security-Policy')) reply.header('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    return payload;
  });
  app.setErrorHandler((error,_request,reply)=>{
    const status=error instanceof RelayError ? error.status : error instanceof z.ZodError ? 400 :
      (error && typeof error==='object' && 'statusCode' in error ? Number(error.statusCode) : 500);
    return reply.code(status).type('text/plain').send(error instanceof RelayError ? error.message :
      status<500 ? 'Check the form, station code or receipt and try again.' : 'Local storage is unavailable. Keep the source and try again.');
  });
  const formSchema=z.object({id:z.uuid(),access:z.string().max(128),packet:z.string().max(90_000).optional(),
    text:z.string().max(12_000).optional(),place:z.string().max(300).optional()}).strict();
  const checkForm=(token='')=>`<form method="post" action="/status"><label>Hotspot receipt<input name="receipt" required value="${escape(token)}"></label><button>Check delivery status</button></form>`;
  function page(title:string,content:string,script:string) {
    const nonce=randomBytes(18).toString('base64');
    const csp=`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;
    return {csp,body:`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${title} · SAHAY</title><style nonce="${nonce}">*{box-sizing:border-box}body{max-width:42rem;margin:2rem auto;padding:0 1rem;font:1rem/1.5 system-ui;color:#19312b;background:#f6f8f5}label,textarea,input,button{display:block;margin:.6rem 0}textarea,input{width:100%;padding:.6rem;font:inherit}button{padding:.65rem 1rem;font:inherit}form{margin:1rem 0 2rem}code{overflow-wrap:anywhere}</style></head>
      <body><main><p>SAHAY · Relief station${config.demo?' · Synthetic exercise with a simulated control room':''}</p><h1>${title}</h1>${content}</main>
      <script nonce="${nonce}">${script}</script></body></html>`};
  }
  const stationCode='<label>Station access code<input type="password" name="access" required maxlength="128" autocomplete="off"></label>';
  const idField=()=>'<input type="hidden" name="id" value="'+randomUUID()+'">';
  app.get('/',async(_request,reply)=>{
    const bridge=dashboard ? `const dashboard=${JSON.stringify(dashboard)};
      addEventListener('message',e=>{if(e.source!==window.opener || e.origin!==dashboard || e.data?.type!=='sahay-report' || typeof e.data.packet!=='string')return;
        document.getElementById('saved').open=true;document.getElementById('packet').value=e.data.packet;});
      window.opener?.postMessage({type:'sahay-hotspot-ready'},dashboard);` : '';
    const view=page('Report at this hotspot',`<p>This station saves text during an internet outage and forwards it when connected. Keep your receipt to check delivery.</p>
      <details id="saved"><summary>Saved phone report</summary><form method="post" action="/submit">${idField()}<label>Report packet<textarea required maxlength="90000" id="packet" name="packet"></textarea></label>${stationCode}<button>Save phone report at hotspot</button></form></details>
      <h2>New report</h2><form method="post" action="/submit">${idField()}<label>What is happening?<textarea name="text" required maxlength="12000"></textarea></label><label>Reported place<input name="place" maxlength="300"></label>${stationCode}<button>Save new report at hotspot</button></form>
      <h2>Track a receipt</h2>${checkForm()}`,bridge);
    return reply.header('Content-Security-Policy',view.csp).type('text/html').send(view.body);
  });
  app.post('/submit',async(request,reply)=>{
    const input=formSchema.parse(request.body);
    if (!timingSafeEqual(accessHash,createHash('sha256').update(input.access).digest())) throw new RelayError(403,'Check the posted station access code.');
    let saved;
    try {
      saved=input.packet ? queue.save({packet:input.packet}) :
        queue.save({id:input.id,fields:[input.text??'',input.place||null,null,null]});
    } catch(error) {
      if (error instanceof RelayError) throw error;
      if (error instanceof z.ZodError || error instanceof SyntaxError || (error instanceof Error && error.message==='Invalid delivery packet.')) throw new RelayError(400,'Check the report packet or text.');
      throw error;
    }
    const bridge=dashboard ? `window.opener?.postMessage(${JSON.stringify({type:'sahay-hotspot-received',...saved})},${JSON.stringify(dashboard)});` : '';
    const view=page('Received by hotspot','<p>Your local receipt is <code>'+saved.receipt+'</code>. Keep it private. Check below for the control-room receipt.</p>'+checkForm(saved.receipt),bridge);
    return reply.code(201).header('Content-Security-Policy',view.csp).type('text/html').send(view.body);
  });
  app.post('/status',async(request,reply)=>{
    const {receipt}=z.object({receipt:z.uuid()}).parse(request.body);
    const {reportId,needsAttention}=queue.status(receipt);
    const view=page(reportId?'Received by control room':'Received by hotspot',reportId?
      '<p>Control-room receipt <code>'+escape(reportId)+'</code>. Review and response have separate statuses.</p>':
      '<p>'+ (needsAttention?'The station operator needs to check forwarding. The report is stored here.':'Awaiting a control-room receipt. The source is stored here.')+'</p>'+checkForm(receipt),'');
    return reply.header('Content-Security-Policy',view.csp).type('text/html').send(view.body);
  });
  return app;
}
