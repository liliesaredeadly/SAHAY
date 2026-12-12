import { SaxesParser } from 'saxes';
import { placeKey, resolveWeatherArea, weatherRegion, type WeatherArea } from './areas';
import type { RainWarning, WeatherNotice } from './types';

const capNamespace = 'urn:oasis:names:tc:emergency:cap:1.2';
export const portal = 'https://sachet.ndma.gov.in';
export const capUrl = (id: string) => `${portal}/cap_public_website/FetchXMLFile?identifier=${id}`;

interface Element { name: string; ns: string; text: string; children: Element[] }
export function parseXml(source: string): Element {
  const parser = new SaxesParser({ xmlns: true });
  const stack: Element[] = [];
  let root: Element | undefined;
  parser.on('doctype', () => { throw new Error('Unexpected document type in feed'); });
  parser.on('opentag', tag => {
    const node: Element = { name: tag.local, ns: tag.uri, text: '', children: [] };
    if (stack.length > 32) throw new Error('Unexpected feed structure');
    if (stack.length) stack.at(-1)!.children.push(node);
    else root = node;
    stack.push(node);
  });
  const append = (text: string) => { if (stack.length) stack.at(-1)!.text += text; };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => { stack.pop(); });
  parser.write(source).close();
  if (!root) throw new Error('Missing document');
  return root;
}
export const children = (node: Element, key: string) => node.children.filter(child => child.name === key && child.ns === node.ns);
export const value = (node: Element, key: string) => children(node, key)[0]?.text.trim() ?? '';

function instant(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) throw new Error('Missing CAP validity');
  return new Date(text).toISOString();
}

// SACHET appends the publishing agency to its incident identifier. CAP
// references retain the original agency and sent time across reissuances.
function threadKey(sender: string, identifier: string, sent: string) {
  const sachet = /^IN-(\d+)(?:_\d+)?$/i.exec(identifier);
  return sachet ? `sachet:${sachet[1]}` : [sender, identifier, sent].join(',');
}

export function parseCap(source: string, sourceId: string) {
  const root = parseXml(source);
  if (root.name !== 'alert' || root.ns !== capNamespace) throw new Error('Expected CAP 1.2');
  const status = value(root, 'status'), scope = value(root, 'scope'), kind = value(root, 'msgType');
  const identifier = value(root, 'identifier'), sender = value(root, 'sender'), sent = instant(value(root, 'sent'));
  if (!status || !scope || !kind || !identifier || !sender) throw new Error('Incomplete CAP header');
  const sachetId = /^IN-(\d+)(?:_\d+)?$/i.exec(identifier)?.[1];
  if (sachetId && sachetId !== sourceId) throw new Error('SACHET identifier mismatch');
  const key = threadKey(sender, identifier, sent);
  const references = value(root, 'references').split(/\s+/).filter(Boolean).map(reference => {
    const [author, id, time] = reference.split(',');
    if (!author || !id || !time) throw new Error('Invalid CAP reference');
    const sent = instant(time);
    return { id: [author, id, sent].join(','), sent, eventKey: threadKey(author, id, sent) };
  }).sort((a, b) => a.sent.localeCompare(b.sent));
  return { kind, status, scope, sourceId, identifier, sender, sent, key, id: [sender, identifier, sent].join(','), references,
    info: children(root, 'info'), sourceUrl: capUrl(sourceId) };
}
export type Cap = ReturnType<typeof parseCap>;

const heavyRain = /\b(?:(?:very\s+|extremely\s+|exceptionally\s+)?heavy|torrential|intense|excessive)\s+(?:to\s+(?:(?:very|extremely)\s+)?heavy\s+)?(?:rain(?:fall|s)?|downpours?)\b|\bcloud\s?burst\b|(?:भारी|मूसलाधार)\s*(?:वर्षा|बारिश)|भारी\s*पावस|मुसळधार\s*पाऊस|ভারী\s*(?:বৃষ্টি|বৰষুণ)|കനത്ത\s*മഴ|അതിശക്തമായ\s*മഴ|கனமழை|భారీ\s*వర్ష|ಭಾರಿ\s*ಮಳೆ|ಭಾರೀ\s*ಮಳೆ|ભારે\s*વરસાદ|ପ୍ରବଳ\s*ବର୍ଷା|ਭਾਰੀ\s*(?:ਮੀਂਹ|ਬਾਰਿਸ਼)/iu;
function rainBulletin(info: Element) {
  const event = value(info, 'event');
  if (heavyRain.test(event)) return true;
  if (!/rain|storm|snow|cyclon|weather|shower|precipitation|cloudburst|flood/i.test(event)) return false;
  const sentences = [value(info, 'headline'), value(info, 'description')].join('\n').split(/[.!?।\n]/u);
  return sentences.some(sentence => {
    const match = heavyRain.exec(sentence);
    if (!match) return false;
    const before = sentence.slice(0, match.index);
    const after = sentence.slice(match.index + match[0].length);
    if (/\b(?:unlikely|avoid|if|during|without|no(?:\s+(?:risk|chance|possibility|warning)\s+of)?)\s+(?:\w+\s+){0,5}$/i.test(before)) return false;
    return !/^\s+(?:is\s+|are\s+)?(?:not expected|not likely|unlikely|has (?:ceased|ended))\b/i.test(after);
  });
}

// Prefer LGD codes to prose. A generic area such as “isolated places” cannot
// establish a district match. The caller distinguishes it from a known miss.
function areaMatch(node: Element, area: WeatherArea, scoped: boolean): boolean | undefined {
  const geocodes = children(node, 'geocode')
    .filter(code => /^LGD District Code$/i.test(value(code, 'valueName')))
    .flatMap(code => value(code, 'value').split(/[\s,;]+/)).filter(Boolean);
  if (geocodes.length) {
    if (!geocodes.every(code => /^\d+$/.test(code))) throw new Error('Invalid district codes');
    return geocodes.includes(area.lgdCode);
  }
  const label = placeKey(value(node, 'areaDesc'));
  const stateKey = placeKey(area.state);
  if ([stateKey, `entire ${stateKey}`, `all districts of ${stateKey}`, `all districts in ${stateKey}`].includes(label)) return true;
  const inState = /\s+districts?\s+(?:of|in)\s+(.+)$/.exec(label);
  const namedRegion = inState && weatherRegion(inState[1]);
  if (namedRegion && namedRegion !== area.region) return false;
  if (!scoped && namedRegion !== area.region) return undefined;
  const list = inState && namedRegion ? label.slice(0, inState.index) : label;
  // Some districts contain “and” in the official name. Resolve each complete
  // label first and only split conjunctions if the complete label is unknown.
  const names = list.split(/[,;\n]+/).map(part => part.trim()).filter(Boolean);
  const matches = names.flatMap(part => {
    const whole = resolveWeatherArea(part, area.region);
    return whole ? [whole] : part.split(/\s+and\s+/).map(name => resolveWeatherArea(name, area.region));
  });
  if (matches.some(match => match?.lgdCode === area.lgdCode)) return true;
  return matches.length && matches.every(Boolean) ? false : undefined;
}

export function localizedWarning(cap: Cap, notice: WeatherNotice, area: WeatherArea, language: string, now: number, scoped: boolean): RainWarning | null {
  if (!cap.info.length) throw new Error('Missing CAP information');
  const possibilities: { info: Element; effectiveAt: string; expiresAt: string; uncertain: boolean }[] = [];
  for (const info of cap.info) {
    const effectiveAt = instant(value(info, 'effective') || cap.sent), expiresAt = instant(value(info, 'expires'));
    if (Date.parse(effectiveAt) > now || Date.parse(expiresAt) <= now) continue;
    const cover = children(info, 'area').map(node => areaMatch(node, area, scoped));
    if (!cover.includes(true) && cover.length && !cover.includes(undefined)) continue;
    possibilities.push({ info, effectiveAt, expiresAt, uncertain: !cover.includes(true) });
  }
  // CAP info blocks can describe different hazards, so each selected block
  // must classify as heavy rain independently or share a classified event.
  const rainEvents = new Set(possibilities.filter(entry => rainBulletin(entry.info)).map(entry => value(entry.info, 'event')));
  const applicable = possibilities.filter(entry => rainEvents.has(value(entry.info, 'event')));
  const confirmed = applicable.filter(entry => !entry.uncertain);
  if (applicable.length && !confirmed.length) throw new Error('District coverage could not be verified');
  const languageOf = (info: Element) => (value(info, 'language') || 'en-US').toLowerCase();
  const preferred = language.toLowerCase().split('-')[0];
  const selected = confirmed.find(entry => languageOf(entry.info).split('-')[0] === preferred)
    ?? confirmed.find(entry => languageOf(entry.info).startsWith('en')) ?? confirmed[0];
  if (!selected) return null;
  const {info, effectiveAt, expiresAt} = selected;
  const headline = value(info, 'headline') || value(info, 'description') || value(info, 'event');
  return { ...notice, district: area.district, state: area.state, issuer: value(info, 'senderName') || notice.issuer,
    severity: value(info, 'severity'), language: languageOf(info), effectiveAt, expiresAt, headline,
    description: value(info, 'description'), instruction: value(info, 'instruction') };
}
