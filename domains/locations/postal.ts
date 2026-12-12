import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {placeKey,resolveWeatherArea} from '../weather/areas';
import type {Place} from './places';

interface Row {name:string;state:string;district:string;pin:string;lat:number|null;lon:number|null;}
let connection:DatabaseSync|undefined;
function directory(){
  return connection??=new DatabaseSync(join(process.cwd(),'domains','locations','india-postal.sqlite'),{readOnly:true});
}
function place(row:Row):Place {
  return {name:row.name,postcode:row.pin,state:row.state,district:row.district,
    ...(row.lat!==null&&row.lon!==null?{center:[row.lat,row.lon] as [number,number]}:{})};
}

export function searchPostal(query:string):Place[] {
  const words=placeKey(query).split(/[ ,]+/).filter(Boolean);
  const first=words[0]??'';
  if(first.length<2||words.length>8)return [];
  const numeric=/^\d+$/.test(first);
  if(numeric&&!/^\d{6}$/.test(first))return [];
  const predicate=numeric?'pin = ?':'key >= ? AND key < ?';
  const params=numeric?[first]:[first,first+'\u{10ffff}'];
  // The prefix and PIN indexes bound the scan before matching extra words.
  const filters=words.slice(1).map(()=>" AND instr(lower(key || ' ' || district || ' ' || state || ' ' || pin), ?) > 0").join('');
  const sql='SELECT name,state,district,pin,lat,lon FROM places WHERE '+predicate+filters+
    ' ORDER BY (key = ?) DESC, length(key), key, pin LIMIT 8';
  return (directory().prepare(sql).all(...params,...words.slice(1),words.join(' ')) as unknown as Row[]).map(place);
}

// The caller asks the citizen to confirm this approximate district.
export function nearbyPostal(latitude:number,longitude:number):Place|null {
  const lonScale=111*Math.cos(latitude*Math.PI/180);
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<6||latitude>38||longitude<68||longitude>98)return null;
  const rows=directory().prepare('SELECT name,state,district,pin,lat,lon FROM places WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?')
    .all(latitude-5/111,latitude+5/111,longitude-5/lonScale,longitude+5/lonScale) as unknown as Row[];
  let closest:Row|null=null,distance=5;
  for(const row of rows){
    const km=Math.hypot((row.lat!-latitude)*111,(row.lon!-longitude)*lonScale);
    if(km<distance){distance=km;closest=row;}
  }
  return closest?place(closest):null;
}

export function nearbyWarningArea(latitude:number,longitude:number) {
  const nearest=nearbyPostal(Number(latitude.toFixed(2)),Number(longitude.toFixed(2)));
  const area=nearest&&resolveWeatherArea(nearest.district,nearest.state);
  if(!nearest||!area)return null;
  return {name:nearest.name,postcode:nearest.postcode,district:area.district,state:area.state,approximate:true};
}
