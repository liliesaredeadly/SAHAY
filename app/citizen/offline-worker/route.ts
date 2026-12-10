// Navigation fallback only. Never cache authenticated HTML, RSC data, responses or session tokens.
const fallback = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · SAHAY</title><style>body{max-width:36rem;margin:15vh auto;padding:0 1.25rem;font:1.1rem/1.6 system-ui;color:#26392d;background:#f8f9f4}a{color:#74341d}</style>
<main><h1>You’re offline</h1><p>Reports saved on this device stay in this browser. Reconnect and open your dashboard with the same account to resume delivery.</p>
<a href="/citizen">Try my dashboard again</a></main><script>
async function reconnect() {
  if (!navigator.onLine) return;
  try {
    const response = await fetch('/api/health',{cache:'no-store',credentials:'omit'});
    if (response.ok) location.reload();
  } catch {}
}
window.addEventListener('online',reconnect);
setInterval(reconnect,3000);
</script></html>`;

const worker = `
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate' && url.origin === self.location.origin &&
      (url.pathname === '/citizen' || url.pathname === '/citizen/report')) {
    event.respondWith(fetch(event.request).catch(() => new Response(${JSON.stringify(fallback)}, {
      headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}
    })));
  }
});`;

export function GET() {
  return new Response(worker,{headers:{
    'Content-Type':'application/javascript; charset=utf-8', 'Cache-Control':'no-store',
    'Service-Worker-Allowed':'/citizen', 'X-Content-Type-Options':'nosniff',
  }});
}
