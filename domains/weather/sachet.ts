import { regions, type RegionCode } from '../reporting/regions';
import { children, parseXml, portal, value } from './cap';
import { withWeatherAbort } from './cancellation';

const base = `${portal}/cap_public_website`;
export const activeUrl = `${base}/FetchAllAlertDetails`;
const feedSlugs: Partial<Record<RegionCode, string>> = {
  AN: 'andaman', AP: 'andhra', AR: 'arunachal', DH: 'dadra', HP: 'himachal', JK: 'jammu',
  MP: 'madhya', TN: 'tamil', UP: 'uttar', WB: 'west',
};
export function stateFeedUrl(region: RegionCode) {
  return `${base}/rss/rss_${feedSlugs[region] ?? regions[region].name.toLowerCase()}.xml`;
}

function indexEntry(link: string, published: string) {
  const id = /^https:\/\/sachet\.ndma\.gov\.in\/cap_public_website\/FetchXMLFile\?identifier=(\d{1,32})$/.exec(link)?.[1];
  const date = Date.parse(published);
  if (!id || !Number.isFinite(date)) throw new Error('Invalid SACHET feed item');
  return { id, date };
}

export function readIndex(source: string, url: string) {
  if (/^\s*<html[\s>]/i.test(source)) {
    // The public RSS URL currently returns a server-rendered HTML version of
    // the feed even when the client requests XML. Verify its channel identity.
    const identity = /<div\s+id="logo">\s*<a\s+href="([^"]+)"/i.exec(source)?.[1];
    const list = /<dl\b[^>]*>([\s\S]*?)<\/dl>/i.exec(source)?.[1];
    if (identity !== url || list === undefined || !source.includes('CAP Integrated Alert System Warning Updates')) throw new Error('Unexpected SACHET feed');
    const rows = Array.from(list.matchAll(/<dd\b[^>]*>\s*<a\s+href="([^"]+)"[^>]*>[\s\S]*?<\/dd>\s*<dt\b[^>]*>[\s\S]*?<span\s+class="comments">([^<]+)<\/span>\s*<\/dt>/gi));
    if (rows.length !== (list.match(/<dd\b/gi) ?? []).length || (!rows.length && list.trim())) throw new Error('Incomplete SACHET feed');
    return rows.map(row => indexEntry(row[1], row[2]));
  }
  const root = parseXml(source);
  const channel = children(root, 'channel')[0];
  if (root.name !== 'rss' || !channel || value(channel, 'link') !== url) throw new Error('Unexpected RSS channel');
  return children(channel, 'item').map(item => indexEntry(value(item, 'link'), value(item, 'pubDate')));
}

export function activeEntries(text: string): {id: string; issuer: string}[] {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows) || rows.length > 5000) throw new Error('Unexpected active warning index');
  return rows.flatMap(row => {
    if (!row || (typeof row.identifier === 'number' && !Number.isSafeInteger(row.identifier))
      || !/^\d{1,32}$/.test(String(row.identifier)) || typeof row.alert_source !== 'string'
      || ![true, false, 'true', 'false'].includes(row.disseminated)) throw new Error('Incomplete active warning index');
    return row.disseminated === true || row.disseminated === 'true' ? [{ id: String(row.identifier), issuer: row.alert_source }] : [];
  });
}

async function responseText(response: Response,signal:AbortSignal) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty SACHET response');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try{for (;;) {
    const part = await withWeatherAbort(reader.read(),signal);
    if (part.done) break;
    bytes += part.value.length;
    if (bytes > 4_000_000) throw new Error('Oversized SACHET response');
    text += decoder.decode(part.value, { stream: true });
  }
  return text + decoder.decode();
  }catch(error){void reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
}

export function sachetClient(request: typeof fetch, clock: () => number) {
  const cache = new Map<string, { text: string; etag: string | null; checked: number }>();
  const pending = new Map<string, {promise:Promise<string>;controller:AbortController;readers:number}>();
  let characters = 0;
  async function refresh(url: string,caller:AbortSignal) {
    const saved = cache.get(url);
    const signal=AbortSignal.any([caller,AbortSignal.timeout(8000)]);
    const response = await withWeatherAbort(request(url, { cache: 'no-store', redirect: 'error', signal,
      headers: { Accept: 'application/xml, application/rss+xml, application/json, text/html',
        ...(saved?.etag ? { 'If-None-Match': saved.etag } : {}) } }),signal);
    signal.throwIfAborted();
    if (response.status === 304 && saved) { saved.checked = clock(); return saved.text; }
    if (response.status !== 200) {void response.body?.cancel().catch(()=>{});throw new Error('SACHET feed unavailable');}
    const text = await responseText(response,signal);
    signal.throwIfAborted();
    if (saved) { cache.delete(url); characters -= saved.text.length; }
    cache.set(url, { text, etag: response.headers.get('etag'), checked: clock() });
    characters += text.length;
    while (cache.size > 1500 || characters > 12_000_000) {
      const oldest = cache.keys().next().value!;
      characters -= cache.get(oldest)!.text.length;
      cache.delete(oldest);
    }
    return text;
  }
  const load = (url: string,signal?:AbortSignal) => {
    signal?.throwIfAborted();
    const fresh = cache.get(url);
    if (fresh && clock() - fresh.checked < 60_000) return withWeatherAbort(Promise.resolve(fresh.text),signal);
    let entry=pending.get(url);
    if(!entry){
      const controller=new AbortController();
      entry={controller,readers:0,promise:refresh(url,controller.signal)};
      const current=entry;
      current.promise=current.promise.finally(()=>{if(pending.get(url)===current)pending.delete(url);});
      pending.set(url,current);
    }
    const current=entry;current.readers++;
    return withWeatherAbort(current.promise,signal).finally(()=>{
      current.readers--;
      // Shared refreshes outlive one cancelled caller, but never all callers.
      if(current.readers===0&&pending.get(url)===current){pending.delete(url);current.controller.abort();}
    });
  };
  return Object.assign(load, { lastChecked: (url: string) => cache.get(url)?.checked ?? clock() });
}
