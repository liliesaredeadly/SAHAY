import {readFileSync} from 'node:fs';
import {join} from 'node:path';

export const dynamic = 'force-static';

function offlinePage() {
  const capture = readFileSync(join(process.cwd(),'public','offline-capture.js'),'utf8').replace(/<\/script/gi,'<\\/script');
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline report · SAHAY</title><style>body{max-width:34rem;margin:8vh auto;padding:0 1.25rem;font:1rem/1.5 system-ui;color:#26392d;background:#f8f9f4}
h1{line-height:1.15}label{display:block;font-weight:600;margin:1rem 0 .3rem}textarea,input{width:100%;box-sizing:border-box;font:inherit;padding:.7rem;border:1px solid #718274;border-radius:.4rem;background:white}
button{font:inherit;font-weight:600;color:white;background:#264b3d;border:0;border-radius:.45rem;padding:.65rem 1rem;margin-top:.75rem;cursor:pointer}a{color:#2a5241}code{font-size:1.1rem;user-select:all}
</style><main><p>SAHAY · Citizen reporting</p><h1>You’re offline</h1>
<p>Save a text report on this device. When you reconnect, enter its recovery code in your signed-in dashboard to send it.</p>
<p>Your exact source stays on this device until delivery. The server keeps a private original and uses a masked copy in routine views and AI.</p>
<form id="capture" autocomplete="off"><label for="message">What is happening?</label>
<textarea id="message" rows="5" maxlength="12000" required></textarea>
<label for="landmark">Incident site or landmark · optional</label><input id="landmark" maxlength="160">
<button id="save" type="submit">Save on this device</button></form>
<p id="status" role="status"></p><section id="saved" hidden><h2>Keep your recovery code</h2>
<p>Copy this code somewhere private. Use the same browser, open Report delivery, then choose “Recover a report saved offline”.</p>
<p><code id="code" tabindex="0"></code></p><button id="another" type="button">Write another report</button></section>
<p><a id="dashboard" hidden href="/citizen">Open my dashboard</a></p>
<noscript>Enable JavaScript to save offline.</noscript></main><script>${capture}</script></html>`;
}

export function GET() {
const worker = `
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => event.waitUntil((async () => {
  let data;
  try { data=event.data.json(); } catch { return; }
  if (!data || !Number.isFinite(data.deadline) || Date.now()>=data.deadline || typeof data.title!=='string' || typeof data.body!=='string') return;
  const cache=await caches.open('sahay-push-context-v1');
  const owner=await (await cache.match('/citizen/push-owner'))?.text();
  if (!owner || owner!==data.owner) return;
  if(await (await cache.match('/citizen/push-area'))?.text()!==JSON.stringify([owner,data.state,data.district]))return;
  await self.registration.showNotification(data.title.slice(0,120),{body:data.body.slice(0,300),tag:'sahay-weather-'+data.eventKey,renotify:true});
})()));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/citizen'));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate' && url.origin === self.location.origin &&
      (url.pathname === '/citizen' || url.pathname === '/citizen/report')) {
    event.respondWith(fetch(event.request).catch(() => new Response(${JSON.stringify(offlinePage())}, {
      headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"}
    })));
  }
});`;

  return new Response(worker,{headers:{
    'Content-Type':'application/javascript; charset=utf-8', 'Cache-Control':'no-store',
    'Service-Worker-Allowed':'/citizen', 'X-Content-Type-Options':'nosniff',
  }});
}
