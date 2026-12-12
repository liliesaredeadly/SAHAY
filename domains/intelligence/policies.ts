import type { DisasterDomain, Evidence, NeedDomain, Severity, Urgency } from '../../types/domain';
import type { ClassifiedNeed } from './types';

export const HISTORICAL = /\b(?:yesterday|last\s+(?:night|week|month|year)|previously|earlier|drill|simulation|hypothetical|pretend|he said|she said|quoted|if|might|would|could become|is anyone|are any people|what if|agar|jodi)\b|बीते|अभ्यास|अगर|यदि|গতকাল|মহড়া|যদি/i;
export const SCENARIO = /\b(?:drill|simulation|hypothetical|pretend|prank|just kidding|mohora|mahara|mazaak|mazak)\b|मॉक\s*ड्रिल|अभ्यास|मज़ाक|मजाक|মহড়া|মজা\s*কর/i;
/** An active exercise scopes its following claims; past/negated mentions do not veto a real current clause. */
export function hasActiveScenario(source:string):boolean{
 return sourceClauses(source).some(clause=>SCENARIO.test(clause)&&
  !/\b(?:yesterday|earlier|previously|last\s+(?:night|week|month|year)|gotokal|goto kal|tomorrow|next\s+(?:week|month)|will be|kal\b.*\b(?:tha|thi|the|hoga))\b|बीते|\b(?:tha|thi|chhilo)\b|था|थी|थे|होगा|গতকাল|ছিল|আগামী/i.test(clause)&&
  !/\b(?:not\s+(?:a\s+)?(?:drill|simulation|prank)|no\s+(?:drill|simulation|prank)|(?:drill|mohora|mazaak|mazak)\s+(?:nahi|nahin|noy|noi))\b|(?:अभ्यास|ड्रिल|मज़ाक|मजाक)\s*(?:नहीं|नही)|(?:মহড়া|মজা)\s*(?:নয়|নয়|নই)/i.test(clause));
}
const NEGATED = /\b(?:no one|nobody)\s+(?:(?:is|are|was|were)\s+)?(?:trapped|stranded|stuck)|\b(?:not|no|without|don't)\b.{0,40}\b(?:need|help|required|rescue|boat|injur\w*)\b|\bno\s+(?:injur\w*|danger)\b|घायल\s+नहीं|फंसे\s+नहीं|আহত\s+নয়/i;
const SAFE = /\b(?:safe(?:\s+now)?|non[- ]?urgent|no present danger|no danger)\b|सुरक्षित|নিরাপদ/i;
const TRAPPED = /\b(?:trapped|stranded|stuck|fanse|phase|fase|phanse|fasse|atke|atka|aatke)\b|फंस|फँस|আটকে|আটকা/i;
const RISING = /\b(?:water\s+(?:level\s+)?(?:is\s+)?(?:rapidly\s+|still\s+)?rising|rising\s+water|(?:paani|pani|jal|jol)\s+(?:(?:tez[iy]?|druto)\s+)?(?:badh\w*|bar[cd]h\w*))\b|(?:पानी|जल)[^.!?।\n]{0,24}बढ़|(?:পানি|জল)[^.!?।\n]{0,24}বাড়/i;
const NEGATED_DANGER = /\b(?:no one|nobody)\s+(?:(?:is|are|was|were)\s+)?(?:trapped|stranded|stuck|drowning|unconscious)|\b(?:not|no)\s+(?:severe\s+)?(?:trapped|stranded|stuck|drowning|unconscious|bleeding|in danger)|\bwater\s+(?:is\s+)?not\s+rising|\bno\s+(?:rising water|danger)\b|\b(?:fase|phanse|atke)\s+(?:nahi|nahin|nei)\b|फंसे\s+नहीं|আটকে\s+নেই/i;
const IMMEDIATE = /\b(?:drowning|cannot breathe|can't breathe|unconscious|bleeding heavily|severe bleeding|life[- ]threatening|saans nahi (?:aa|le)|shash nite parchhi na)\b|डूब\s*(?:रहा|रहे|रही)|(?:सांस|साँस)\s*(?:ले\s*)?नहीं|ডুবে\s*যাচ্ছি|ডুবে\s*যাচ্ছে|শ্বাস\s*নিতে\s*পারছি\s*না/i;
const REQUEST = /\b(?:need|needs|required|request|want|chahiye|dorkar|help|urgent)\b|चाहिए|ज़रूरत|जरूरत|মদত|দরকার|চাই/i;
const FOOD = /\b(?:food|drinking water|water|khana|khaana|khabar|khaabar|paani|pani|jol)\b|खाना|पानी|भोजन|খাবার|পানীয়|জল|পানি/i;
const RESCUE = /\b(?:rescue|evacuat\w*|boat|uddhar|nauka)\b|बचाव|नाव|निकाल|উদ্ধার|নৌকা/i;
const MEDICAL = /\b(?:injur\w*|bleed\w*|medical|doctor|ambulance|broken leg|fracture|unconscious)\b|घायल|खून|चिकित्सा|আহত|রক্ত|ডাক্তার/i;

export const NEED_TITLES: Record<NeedDomain, string> = { food_water: 'Food and drinking water', rescue_evacuation: 'Rescue and evacuation', medical: 'Medical assistance', life_safety: 'Immediate life safety', shelter: 'Safe shelter', missing_persons: 'Missing persons support', vulnerable_population: 'Support for vulnerable people', utilities: 'Essential utilities and access', sanitation: 'Sanitation and safe water', other: 'Other reported assistance' };
const NEGATED_LOCAL = /\b(?:fanse|phase|fasse|atka|trapped|rescue|boat|uddhar|ambulance)\s+(?:nahi[n]?|nei|lagbe na)\b|\b(?:injured|aahot|ahoto|ghayal)\s+(?:nahi[n]?|nei)\b|(?:फँसे|फंसे|फँसा|फंसा|डूब\s*रहे)\s*नहीं|(?:আটকা|আটকে|আহত)\s*(?:নেই|নয়|নই)|(?:নৌকা|উদ্ধার)\s*(?:দরকার\s*নেই|লাগবে\s*না)|(?:पानी|जल)[^,।.!?]{0,20}(?:नहीं\s*बढ़|बढ़\s*नहीं)|(?:পানি|জল)[^,।.!?]{0,20}বাড়ছে\s*না|(?:pani|paani|jol)\s+(?:nahi[n]?\s+badh|barchhe\s+na|badh\s+nahi[n]?)/i;
const SAFE_LOCAL = /\b(?:sab surakshit|sobai nirapod|everyone is safe now)\b/i;
export function hasImmediateDanger(text: string): boolean { return sourceClauses(text).some(clause => !NEGATED_DANGER.test(clause) && !NEGATED_LOCAL.test(clause) && (TRAPPED.test(clause) && RISING.test(clause) || IMMEDIATE.test(clause))); }
export function hasWorseningWater(text: string): boolean {
  return sourceClauses(text).some(clause => RISING.test(clause) && !NEGATED_DANGER.test(clause) && !NEGATED_LOCAL.test(clause) &&
    /\b(?:rapidly|quickly|faster|fast|druto|tezi se)\b|तेज़?ी\s*से|दोगुन|দ্রুত|হু\s*হু/i.test(clause));
}
export function sourceClauses(text: string): string[] { return text.split(/[.!?;\n।]|,(?=\s*(?:no|not|safe)\b)|\b(?:while|whereas|however|but|lekin|kintu)\b|लेकिन|কিন্তু/i).map(value => value.trim()).filter(Boolean); }
export function activeContext(text: string): boolean { return !HISTORICAL.test(text); }
export function hasCurrentRequest(text: string): boolean { return activeContext(text) && sourceClauses(text).some(clause => REQUEST.test(clause) && !NEGATED.test(clause) && !NEGATED_DANGER.test(clause) && !NEGATED_LOCAL.test(clause) && !SAFE.test(clause) && !SAFE_LOCAL.test(clause)); }

export function domainsFor(text: string): NeedDomain[] {
  if (!activeContext(text)) return [];
  const found = new Set<NeedDomain>();
  if (hasImmediateDanger(text)) { found.add('rescue_evacuation'); found.add('life_safety'); }
  for (const clause of sourceClauses(text)) {
    if (NEGATED.test(clause) || NEGATED_DANGER.test(clause) || NEGATED_LOCAL.test(clause) || SAFE.test(clause) || SAFE_LOCAL.test(clause)) continue;
    if (TRAPPED.test(clause) || RESCUE.test(clause)) found.add('rescue_evacuation');
    if (MEDICAL.test(clause)) found.add('medical');
    if (FOOD.test(clause) && REQUEST.test(clause) && !RISING.test(clause)) found.add('food_water');
    if (/\b(?:shelter|tent|homeless|home destroyed|house destroyed)\b|आश्रय|बेघर|ঘরহীন|আশ্রয়/i.test(clause)) found.add('shelter');
    if (/\b(?:missing\s+(?:person|people|child|son|daughter|family)|lost\s+(?:child|son|daughter))\b|लापता|নিখোঁজ/i.test(clause)) found.add('missing_persons');
    if (/\b(?:elderly|pregnan\w*|disabil\w*|infant|baby|babies)\b|बुजुर्ग|गर्भवती|शिशु|বৃদ্ধ|গর্ভবতী|শিশু/i.test(clause) && (REQUEST.test(clause) || TRAPPED.test(clause))) found.add('vulnerable_population');
    if (/\b(?:power outage|no electricity|electricity cut|blocked road|road blocked|fallen power|power line)\b|बिजली|বিদ্যুৎ/i.test(clause)) found.add('utilities');
    if (/\b(?:sewage|sanitation|toilet|contaminated water|dirty water)\b|शौचालय|सीवेज|পয়ঃ|দূষিত\s*জল/i.test(clause)) found.add('sanitation');
  }
  return [...found];
}

export function classifyDisaster(evidence: Evidence[]): DisasterDomain | null {
  const patterns: Array<[DisasterDomain, RegExp]> = [['flood', /\bflood\w*\b|water\s+(?:is\s+)?rising|paani\s+badh|pani\s+barchh|बाढ़|पानी.*बढ़|বন্যা|পানি\s*বাড়/i], ['cyclone', /\b(?:cyclone|hurricane|typhoon)\b|चक्रवात|ঘূর্ণিঝড়/i], ['fire', /\b(?:fire|burning|smoke)\b|आग|অগ্নি|আগুন/i], ['earthquake', /\bearthquake\b|भूकंप|ভূমিকম্প/i], ['landslide', /\blandslide\b|भूस्खलन|ভূমিধস/i], ['infrastructure', /\b(?:bridge collapsed|building collapsed|power outage|road blocked|blocked road)\b|पुल.*टूट|সেতু.*ভেঙ/i]];
  const deniedDisaster = /\b(?:no|not)\s+(?:a\s+)?(?:flood|cyclone|fire|earthquake|landslide)\b|बाढ़\s+नहीं|বন্যা\s+নেই/i;
  const current = evidence.filter(item => item.source === 'text' || item.source === 'transcript').filter(item => activeContext(item.quote)).flatMap(item => sourceClauses(item.quote)).filter(clause => !deniedDisaster.test(clause) && !NEGATED_LOCAL.test(clause) && !NEGATED_DANGER.test(clause)).join('\n');
  const matches = patterns.filter(([domain, pattern]) => pattern.test(current) || domain === 'flood' && sourceClauses(current).some(clause => RISING.test(clause) && !NEGATED_LOCAL.test(clause) && !NEGATED_DANGER.test(clause)));
  return matches.length === 1 ? matches[0]![0] : null;
}

export function urgencyFor(domain: NeedDomain, evidence: Evidence[]): Urgency | null {
  const text = evidence.map(item => item.quote).join('\n');
  if (!activeContext(text)) return null;
  if ((domain === 'rescue_evacuation' || domain === 'life_safety' || domain === 'medical') && hasImmediateDanger(text)) return 'U0';
  if (/\b(?:non[- ]?urgent|tomorrow|prepar\w*|later|not urgent)\b|कल\s*के\s*लिए/i.test(text)) return 'U4';
  if (domain === 'rescue_evacuation' || domain === 'life_safety') return 'U1';
  if (domain === 'medical' || domain === 'missing_persons' || domain === 'vulnerable_population') return 'U2';
  if (/\b(?:urgent|immediately|no water for (?:2|3|two|three) days|severe dehydration)\b/i.test(text)) return 'U2';
  return 'U3';
}

export function overallSeverity(needs: ClassifiedNeed[], evidence: Evidence[]): { severity: Severity | null; explanation: string } {
  const danger = evidence.find(item => activeContext(item.quote) && hasImmediateDanger(item.quote));
  if (danger) return { severity: 'S0', explanation: `Extreme present-danger wording: “${danger.quote}”. Human verification is required.` };
  const ordered = needs.filter(item => item.urgency !== null).sort((a,b) => Number(a.urgency![1]) - Number(b.urgency![1]));
  const highest = ordered[0];
  if (highest?.urgency) return { severity: `S${highest.urgency[1]}` as Severity, explanation: `${highest.title}: “${highest.evidence[0]?.quote ?? ''}”. Overall severity follows supported current impact, independently of confidence.` };
  const safe = evidence.find(item => activeContext(item.quote) && sourceClauses(item.quote).some(clause => (SAFE.test(clause) || SAFE_LOCAL.test(clause)) && !/(?:\bnot\s+safe|unsafe)\b|सुरक्षित\s+नहीं|নিরাপদ\s+নয়/i.test(clause)));
  return safe ? { severity: 'S4', explanation: `Explicit safe wording: “${safe.quote}”. This remains an unverified source claim.` } : { severity: null, explanation: 'No grounded current urgency or severity can be established. Manual verification is required.' };
}

export const RESOURCE_TYPES: Partial<Record<NeedDomain, string[]>> = { food_water: ['Drinking water', 'Food packets'], rescue_evacuation: ['Rescue boat', 'Life jackets'], medical: ['First aid supplies', 'Stretcher'], life_safety: ['Emergency rescue equipment'], shelter: ['Temporary shelter', 'Blankets'], missing_persons: ['Missing-person registration support'], vulnerable_population: ['Accessible transport', 'Care support'], utilities: ['Utility restoration equipment'], sanitation: ['Sanitation supplies', 'Water purification supplies'] };
