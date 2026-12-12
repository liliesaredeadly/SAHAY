import { InvalidWeatherArea, readRainWarnings } from '../../../domains/weather/warnings';
import { withWeatherAbort } from '../../../domains/weather/cancellation';

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const headers = { 'Cache-Control': 'no-store' };
  const active=new AbortController();
  const cancel=()=>active.abort(request.signal.reason);
  if(request.signal.aborted)cancel();else request.signal.addEventListener('abort',cancel,{once:true});
  const deadline=setTimeout(()=>active.abort(new DOMException('Weather request deadline','TimeoutError')),25_000);
  try {
    const result = await withWeatherAbort(readRainWarnings({ district: search.get('district') ?? '', state: search.get('state') ?? '', language: search.get('language') || 'en' },{signal:active.signal}),active.signal);
    const body=JSON.stringify(result);
    if(new TextEncoder().encode(body).byteLength>4_000_000)throw new Error('Oversized weather response');
    return new Response(body,{headers:{...headers,'Content-Type':'application/json'}});
  } catch (error) {
    if (error instanceof InvalidWeatherArea) return Response.json({ error: 'Choose a listed district and state.' }, { status: 400, headers });
    return Response.json({ error: 'Official heavy rain warnings are temporarily unavailable.', sourceUrl: 'https://sachet.ndma.gov.in/' }, { status: 503, headers });
  }finally{clearTimeout(deadline);request.signal.removeEventListener('abort',cancel);active.abort();}
}
