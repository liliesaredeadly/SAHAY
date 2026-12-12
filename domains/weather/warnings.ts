import { placeKey, resolveWeatherArea } from './areas';
import { capUrl, localizedWarning, parseCap, portal, type Cap } from './cap';
import { activeEntries, activeUrl, readIndex, sachetClient, stateFeedUrl } from './sachet';
import type { RainWarningResult, WeatherNotice, WeatherQuery } from './types';

export class InvalidWeatherArea extends Error {}
const historyWindow = 24 * 60 * 60 * 1000;

export function createRainWarningReader(request: typeof fetch, clock = () => Date.now()) {
  const load = sachetClient(request, clock);
  return async ({ district, state, language = 'en' }: WeatherQuery,{signal}: {signal?:AbortSignal}={}): Promise<RainWarningResult> => {
    const area = resolveWeatherArea(district, state);
    if (!area) throw new InvalidWeatherArea('Choose a listed district and state.');
    signal?.throwIfAborted();
    const feed = stateFeedUrl(area.region);
    const [national, stateFeed] = await Promise.all([load(activeUrl,signal), load(feed,signal)]);
    signal?.throwIfAborted();
    const live = activeEntries(national), index = readIndex(stateFeed, feed);
    const activeIds = new Set(live.map(row => row.id));
    // Index membership supplies state scope for district names that recur in
    // different states. Recent history includes explicit CAP cancellations.
    const ids = new Set(index.filter(row => activeIds.has(row.id) || row.date >= clock() - historyWindow).map(row => row.id));
    for (const row of live) {
      if (placeKey(row.issuer) === placeKey(area.state + ' SDMA')) ids.add(row.id);
    }
    if (ids.size > 600) throw new Error('Oversized state warning index');
    const queue = Array.from(ids);
    const documents: Cap[] = [];
    let position = 0;
    async function readNext() {
      while (position < queue.length) {
        signal?.throwIfAborted();
        const id = queue[position++];
        const source=await load(capUrl(id),signal);
        signal?.throwIfAborted();
        const cap = parseCap(source, id);
        documents.push(cap);
      }
    }
    await Promise.all(Array.from({length: Math.min(6, queue.length)}, readNext));
    const now = clock();
    const records = documents.filter(cap => cap.status === 'Actual' && cap.scope === 'Public'
      && ['Alert', 'Update', 'Cancel'].includes(cap.kind) && Date.parse(cap.sent) <= now);
    const byId = new Map(records.map(cap => [cap.id, cap]));
    const superseded = new Set<string>();
    for (const cap of records) {
      if (cap.kind === 'Update' || cap.kind === 'Cancel') {
        for (const ref of cap.references) superseded.add(ref.id);
      }
    }
    function notice(cap: Cap): WeatherNotice {
      const references = new Set<string>();
      const seen = new Set<string>();
      function ancestors(current: Cap): string {
        if (seen.has(current.id)) return current.key;
        seen.add(current.id);
        let first = '';
        for (const ref of current.references) {
          references.add(ref.id);
          references.add(ref.eventKey);
          const prior = byId.get(ref.id);
          const root = prior ? ancestors(prior) : ref.eventKey;
          references.add(root);
          first ||= root;
        }
        return first || current.key;
      }
      const eventKey = ancestors(cap);
      return { id: cap.id, eventKey, references: Array.from(references), issuer: cap.sender, issuedAt: cap.sent, sourceUrl: cap.sourceUrl };
    }
    const checkedAt = new Date(Math.min(load.lastChecked(activeUrl), load.lastChecked(feed), ...documents.map(cap => load.lastChecked(cap.sourceUrl)))).toISOString();
    const result: RainWarningResult = { warnings: [], cancellations: [], district: area.district, state: area.state, checkedAt, sourceUrl: portal + '/' };
    const seenEvents = new Set<string>();
    for (const cap of records.sort((a, b) => b.sent.localeCompare(a.sent) || a.id.localeCompare(b.id))) {
      if (superseded.has(cap.id)) continue;
      const info = notice(cap);
      if (seenEvents.has(info.eventKey)) continue;
      if (cap.kind === 'Cancel') {
        if (cap.references.length) {
          seenEvents.add(info.eventKey);
          for (const ref of cap.references) seenEvents.add(ref.eventKey);
          if (Date.parse(cap.sent) >= now - historyWindow) result.cancellations.push(info);
        }
        continue;
      }
      seenEvents.add(info.eventKey);
      if (!activeIds.has(cap.sourceId)) continue;
      const warning = localizedWarning(cap, info, area, language, now, true);
      if (warning) result.warnings.push(warning);
    }
    signal?.throwIfAborted();
    return result;
  };
}

export const readRainWarnings = createRainWarningReader((url, init) => fetch(url, init));
