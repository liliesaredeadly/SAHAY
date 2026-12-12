import { describe, expect, it, vi } from 'vitest';
import { districtsForState, resolveWeatherArea } from '../domains/weather/areas';
import { capUrl } from '../domains/weather/cap';
import { activeUrl, readIndex, stateFeedUrl } from '../domains/weather/sachet';
import { createRainWarningReader, InvalidWeatherArea } from '../domains/weather/warnings';
import { GET } from '../app/api/weather/route';

const now = Date.parse('2026-12-10T08:00:00Z');
const sent = '2026-12-10T12:00:00+05:30';
const expires = '2026-12-10T18:00:00+05:30';
const query = { district: 'Wayanad', state: 'KL', language: 'ml' };
const feed = stateFeedUrl('KL');
function info({ event = 'Heavy Rain', language = 'en-IN', headline = 'Heavy rain expected', district = '567', area = 'districts of Kerala',
  from = sent, until = expires }: Partial<{event: string; language: string; headline: string; district: string; area: string; from: string; until: string}> = {}) {
  return `<cap:info><cap:language>${language}</cap:language><cap:event>${event}</cap:event><cap:effective>${from}</cap:effective>
    <cap:expires>${until}</cap:expires><cap:senderName>Kerala SDMA</cap:senderName><cap:severity>Severe</cap:severity>
    <cap:headline>${headline}</cap:headline><cap:instruction>Follow the district bulletin.</cap:instruction><cap:area>
    <cap:areaDesc>${area}</cap:areaDesc>${district ? `<cap:geocode><cap:valueName>LGD District Code</cap:valueName><cap:value>${district}</cap:value></cap:geocode>` : ''}</cap:area></cap:info>`;
}
function bulletin(id: string, fields = info(), kind = 'Alert', refs = '', time = sent, status = 'Actual') {
  return `<cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2"><cap:identifier>IN-${id}_1</cap:identifier><cap:sender>Kerala-SDMA</cap:sender>
    <cap:sent>${time}</cap:sent><cap:status>${status}</cap:status><cap:scope>Public</cap:scope><cap:msgType>${kind}</cap:msgType>
    <cap:references>${refs}</cap:references>${fields}</cap:alert>`;
}
function channel(ids: string[]) {
  return `<html><div id="logo"><a href="${feed}">Kerala</a></div>CAP Integrated Alert System Warning Updates<dl>${
    ids.map(id => `<dd><a href="${capUrl(id)}">Notice</a></dd><dt><br><span class="comments">${new Date(now - 3600_000).toUTCString()}</span></dt>`).join('')
  }</dl></html>`;
}
function fixture(messages: Record<string, string>, live = Object.keys(messages)) {
  const resources = new Map<string, string>([
    [activeUrl, JSON.stringify(live.map(identifier => ({identifier, alert_source: 'Kerala SDMA', disseminated: 'true'})))],
    [feed, channel(Object.keys(messages))],
    ...Object.entries(messages).map(([id, xml]): [string, string] => [capUrl(id), xml]),
  ]);
  let time = now;
  const request = vi.fn<typeof fetch>(async (url, init) => {
    const resource = resources.get(String(url));
    if (resource === undefined) return new Response(null, { status: 503 });
    if (new Headers(init?.headers).get('If-None-Match') === '"v1"') return new Response(null, { status: 304 });
    return new Response(resource, { headers: { ETag: '"v1"' } });
  });
  return { read: createRainWarningReader(request, () => time), resources, request, advance: (ms: number) => { time += ms; } };
}

describe('SACHET heavy rain warnings', () => {
  it('resolves the LGD state, district and known former district names exactly', () => {
    expect(districtsForState('കേരളം')).toContain('Wayanad');
    expect(resolveWeatherArea('Aurangabad', 'BR')?.lgdCode).toBe('189');
    expect(resolveWeatherArea('Aurangabad district', 'Maharashtra')?.lgdCode).toBe('469');
    expect(resolveWeatherArea('Waya', 'KL')).toBeNull();
    expect(resolveWeatherArea('Wayanad', 'KA')).toBeNull();
  });
  it('returns the matching language and accurate bulletin fields with safe source links', async () => {
    const data = fixture({'101': bulletin('101', info() + info({language: 'ml-IN', headline: 'കനത്ത മഴ'}))});
    const result = await data.read(query);
    expect(result.checkedAt).toBe(new Date(now).toISOString());
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({headline: 'കനത്ത മഴ', language: 'ml-in', sourceUrl: capUrl('101'), issuer: 'Kerala SDMA',
      expiresAt: new Date(expires).toISOString(), instruction: 'Follow the district bulletin.', eventKey: 'sachet:101', severity: 'Severe'});
    expect((await data.read({...query, language: 'ta'})).warnings[0].language).toBe('en-in');
    expect(data.request).toHaveBeenCalledTimes(3);
  });
  it('treats published LGD codes as authoritative and matches complete area labels', async () => {
    const data = fixture({'10': bulletin('10', info({district: '566', area: 'Wayanad'})),
      '11': bulletin('11', info({district: '', area: 'Idukki and Wayanad districts of Kerala'})),
      '12': bulletin('12', info({district: '', area: 'All districts of Kerala'})),
      '13': bulletin('13', info({district: '', area: 'Kozhikode'}))});
    expect((await data.read(query)).warnings.map(w => w.eventKey).sort()).toEqual(['sachet:11', 'sachet:12']);
  });
  it('distinguishes unverified area coverage from no matching bulletin', async () => {
    await expect(fixture({'11': bulletin('11', info({district: '', area: '4 districts of Kerala'}))}).read(query)).rejects.toThrow(/coverage/);
    expect((await fixture({}).read(query)).warnings).toEqual([]);
    await expect(fixture({}).read({...query, state: 'Assam'})).rejects.toBeInstanceOf(InvalidWeatherArea);
  });
  it('excludes routine rain, tests, expired notices and future effective times', async () => {
    const data = fixture({'11': bulletin('11', info({event: 'Thunderstorm', headline: 'Light rain expected'})),
      '12': bulletin('12', info(), 'Alert', '', sent, 'Test'),
      '13': bulletin('13', info({until: new Date(now).toISOString()})),
      '14': bulletin('14', info({from: new Date(now + 1).toISOString()})),
      '15': bulletin('15', info({event: 'Heavy Snow', headline: 'Heavy rain/snow expected'})),
      '16': bulletin('16', info({event: 'Thunderstorm', headline: 'Lightning expected. Avoid driving during heavy rain.'})),
      '17': bulletin('17', info({event: 'Rainfall', headline: 'No chance of heavy rain.'}))});
    expect((await data.read(query)).warnings.map(w => w.eventKey)).toEqual(['sachet:15']);
  });
  it('replaces referenced alerts even when the update removes the district', async () => {
    const update = bulletin('12', info({district: '566'}), 'Update', `Kerala-SDMA,IN-11_1,${sent}`, '2026-12-10T13:00:00+05:30');
    const data = fixture({'11': bulletin('11'), '12': update});
    expect((await data.read(query)).warnings).toEqual([]);
    const changed = (await data.read({...query, district: 'Thrissur'})).warnings;
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({eventKey: 'sachet:11', references: expect.arrayContaining(['sachet:11'])});
  });
  it('emits only authoritative cancellations and preserves their thread references', async () => {
    const cancel = bulletin('13', '', 'Cancel', `Kerala-SDMA,IN-11_1,${sent}`, '2026-12-10T13:00:00+05:30');
    const result = await fixture({'11': bulletin('11'), '13': cancel}, ['11']).read(query);
    expect(result.warnings).toEqual([]);
    expect(result.cancellations[0]).toMatchObject({eventKey: 'sachet:11', references: expect.arrayContaining(['sachet:11']), sourceUrl: capUrl('13')});
    expect((await fixture({'11': bulletin('11')}, []).read(query)).cancellations).toEqual([]);
  });
  it('uses ETags and rechecks expiry during a cache hit', async () => {
    const data = fixture({'10': bulletin('10', info({until: new Date(now + 1000).toISOString()}))});
    expect((await data.read(query)).warnings).toHaveLength(1);
    data.advance(1000);
    expect((await data.read(query)).warnings).toHaveLength(0);
    data.advance(60_000);
    await data.read(query);
    expect(data.request).toHaveBeenCalledTimes(6);
    expect(new Headers(data.request.mock.calls.at(-1)?.[1]?.headers).get('If-None-Match')).toBe('"v1"');
  });
  it('rejects partial, malformed, unsafe and mismatched sources without a false empty list', async () => {
    const data = fixture({'11': bulletin('11')});
    data.resources.delete(capUrl('11'));
    await expect(data.read(query)).rejects.toThrow(/unavailable/);
    expect(() => readIndex(channel(['11']).replace(capUrl('11'), 'https://example.org/cap'), feed)).toThrow();
    expect(() => readIndex(channel([]).replace(feed, stateFeedUrl('BR')), feed)).toThrow();
    await expect(fixture({'11': '<error/>'}).read(query)).rejects.toThrow();
    const bad = fixture({});
    bad.resources.set(activeUrl, '{}');
    await expect(bad.read(query)).rejects.toThrow();
  });
  it('serves validation and upstream errors with independent HTTP statuses', async () => {
    expect((await GET(new Request('http://localhost/api/weather?district=Missing&state=KL'))).status).toBe(400);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, {status: 503})));
    try {
      const response = await GET(new Request('http://localhost/api/weather?district=Wayanad&state=KL'));
      expect(response.status).toBe(503);
      expect(await response.json()).not.toHaveProperty('warnings');
    } finally { vi.unstubAllGlobals(); }
  });
});
