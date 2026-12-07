export const languageNames = {
  as: 'Assamese', awa: 'Awadhi', bfz: 'Mahasu Pahari', bgc: 'Haryanvi',
  bho: 'Bhojpuri', bn: 'Bengali', brx: 'Bodo', doi: 'Dogri', en: 'English', gbm: 'Garhwali',
  grt: 'Garo', gu: 'Gujarati', hi: 'Hindi', hne: 'Chhattisgarhi', hoc: 'Ho', kha: 'Khasi',
  kn: 'Kannada', kok: 'Konkani', ks: 'Kashmiri', kru: 'Kurukh', lbj: 'Ladakhi',
  lep: 'Lepcha', lus: 'Mizo', mag: 'Magahi', mai: 'Maithili', ml: 'Malayalam',
  mni: 'Manipuri (Meitei)', mr: 'Marathi', nag: 'Nagamese', ne: 'Nepali',
  njz: 'Nyishi', or: 'Odia', pa: 'Punjabi', raj: 'Rajasthani', sa: 'Sanskrit', sat: 'Santali',
  sd: 'Sindhi', ta: 'Tamil', tcy: 'Tulu', te: 'Telugu', trp: 'Kokborok',
  ur: 'Urdu', xnr: 'Kangri',
} as const;

export type OutputLanguage = keyof typeof languageNames;
export interface Region { name: string; language: OutputLanguage; aliases?: readonly string[] }
export const regions = {
  AP: {name: 'Andhra Pradesh', language: 'te', aliases: ['ఆంధ్ర ప్రదేశ్', 'ఆంధ్రప్రదేశ్']},
  AR: {name: 'Arunachal Pradesh', language: 'en'}, AS: {name: 'Assam', language: 'as', aliases: ['অসম']},
  BR: {name: 'Bihar', language: 'hi', aliases: ['बिहार']}, CG: {name: 'Chhattisgarh', language: 'hne'},
  GA: {name: 'Goa', language: 'kok'}, GJ: {name: 'Gujarat', language: 'gu', aliases: ['ગુજરાત']},
  HR: {name: 'Haryana', language: 'hi'}, HP: {name: 'Himachal Pradesh', language: 'hi'},
  JH: {name: 'Jharkhand', language: 'hi'}, KA: {name: 'Karnataka', language: 'kn', aliases: ['ಕರ್ನಾಟಕ']},
  KL: {name: 'Kerala', language: 'ml', aliases: ['കേരളം']}, MP: {name: 'Madhya Pradesh', language: 'hi'},
  MH: {name: 'Maharashtra', language: 'mr', aliases: ['महाराष्ट्र']},
  MN: {name: 'Manipur', language: 'mni'}, ML: {name: 'Meghalaya', language: 'kha'},
  MZ: {name: 'Mizoram', language: 'lus'}, NL: {name: 'Nagaland', language: 'nag'},
  OD: {name: 'Odisha', language: 'or', aliases: ['ଓଡ଼ିଶା', 'Orissa']},
  PB: {name: 'Punjab', language: 'pa', aliases: ['ਪੰਜਾਬ']}, RJ: {name: 'Rajasthan', language: 'hi'},
  SK: {name: 'Sikkim', language: 'ne'}, TN: {name: 'Tamil Nadu', language: 'ta', aliases: ['தமிழ்நாடு']},
  TS: {name: 'Telangana', language: 'te', aliases: ['తెలంగాణ']}, TR: {name: 'Tripura', language: 'bn'},
  UP: {name: 'Uttar Pradesh', language: 'hi'}, UK: {name: 'Uttarakhand', language: 'hi'},
  WB: {name: 'West Bengal', language: 'bn', aliases: ['পশ্চিমবঙ্গ', 'पश्चिम बंगाल']},
  AN: {name: 'Andaman and Nicobar Islands', language: 'hi'}, CH: {name: 'Chandigarh', language: 'pa'},
  DH: {name: 'Dadra and Nagar Haveli and Daman and Diu', language: 'gu'},
  DL: {name: 'Delhi', language: 'hi', aliases: ['दिल्ली']}, JK: {name: 'Jammu and Kashmir', language: 'ks'},
  LA: {name: 'Ladakh', language: 'lbj'}, LD: {name: 'Lakshadweep', language: 'ml'},
  PY: {name: 'Puducherry', language: 'ta', aliases: ['Pondicherry']},
} as const satisfies Record<string, Region>;

export type RegionCode = keyof typeof regions;
export const isRegion = (value: unknown): value is RegionCode => typeof value === 'string' && Object.hasOwn(regions, value);
export const isOutputLanguage = (value: unknown): value is OutputLanguage => typeof value === 'string' && Object.hasOwn(languageNames, value);
export interface LanguagePreference {region?: RegionCode | null; regionalLanguage?: OutputLanguage | null}

export function regionInPlace(place?: string | null): RegionCode | null {
  const parts = (place ?? '').normalize('NFC').toLowerCase().split(/[,;\n]/).map(part => part.trim());
  const matches = (Object.keys(regions) as RegionCode[]).filter(code => {
    const region: Region = regions[code];
    return [region.name, ...(region.aliases ?? [])].some(name => parts.includes(name.normalize('NFC').toLowerCase()));
  });
  return matches.length === 1 ? matches[0] : null;
}

export function translationTargets(preference: LanguagePreference, reportedPlace?: string | null) {
  const region = isRegion(preference.region) ? preference.region : regionInPlace(reportedPlace);
  const regionalLanguage = isOutputLanguage(preference.regionalLanguage) ? preference.regionalLanguage : region ? regions[region].language : null;
  const targets: OutputLanguage[] = ['en', 'hi'];
  if (regionalLanguage && !targets.includes(regionalLanguage)) targets.push(regionalLanguage);
  return {region, regionalLanguage, targets};
}

export interface ReportTranslations {
  region: RegionCode | null;
  regionalLanguage: OutputLanguage | null;
  provenance: 'machine' | 'fixture';
  texts: Partial<Record<OutputLanguage, string | null>>;
}
