import { isRegion, regions, type Region, type RegionCode } from '../reporting/regions';
import directory from './districts.json';

export interface WeatherArea {
  district: string;
  state: string;
  region: RegionCode;
  lgdCode: string;
}

export function placeKey(value: string) {
  return value.normalize('NFKC').toLowerCase().replaceAll('&', ' and ')
    .replace(/[.'’]/g, '').replace(/[-_\s]+/g, ' ').trim();
}

const codes = Object.keys(regions) as RegionCode[];
const districtAliases: Partial<Record<RegionCode, Record<string, string>>> = {
  AS: { 'kamrup metropolitan': 'Kamrup Metro' },
  HR: { gurgaon: 'Gurugram' },
  KA: { bengaluru:'Bengaluru Urban', bangalore:'Bengaluru Urban', 'bangalore urban': 'Bengaluru Urban', 'bangalore rural': 'Bengaluru Rural', mysore: 'Mysuru' },
  KL: { trivandrum: 'Thiruvananthapuram', calicut: 'Kozhikode' },
  MH: { aurangabad: 'Chhatrapati Sambhajinagar', ahmednagar: 'Ahilyanagar', 'mumbai city': 'Mumbai' },
  TN: { madras: 'Chennai', trichy: 'Tiruchirappalli' },
  UP: { allahabad: 'Prayagraj' },
};

export function weatherRegion(value: string): RegionCode | undefined {
  if(placeKey(value)==='pondicherry')return 'PY';
  const code = value.trim().toUpperCase();
  if (isRegion(code)) return code;
  const key = placeKey(value);
  return codes.find(id => {
    const state: Region = regions[id];
    return [state.name, ...(state.aliases ?? [])].some(name => placeKey(name) === key);
  });
}

export function districtsForState(state: string): string[] {
  const region = weatherRegion(state);
  return region ? Object.keys(directory[region]) : [];
}

export function resolveWeatherArea(district: string, state: string): WeatherArea | null {
  const region = weatherRegion(state);
  if (!region) return null;
  const entries = Object.entries(directory[region]);
  const name = placeKey(district).replace(/\s+district$/, '');
  const alias = districtAliases[region];
  const canonical = alias && Object.hasOwn(alias, name) ? alias[name] : undefined;
  const found = entries.find(([label]) => placeKey(label).replace(/\s+district$/, '') === name || label === canonical);
  if (!found) return null;
  return { region, state: regions[region].name, district: found[0], lgdCode: found[1] };
}
