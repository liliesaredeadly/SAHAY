import {regions} from '../reporting/regions';
import {districtsForState,placeKey} from '../weather/areas';

export interface Place {
  name:string;
  state:string;
  district:string;
  postcode?:string;
  center?:[number,number];
}

export function mapsUrl(latitude:number, longitude:number) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(latitude + ',' + longitude);
}

const districts = Object.values(regions).flatMap(({name:state}) =>
  districtsForState(state).map(district=>({name:district,district,state})));

export function districtMatches(query:string):Place[] {
  const words=placeKey(query).split(/[ ,]+/).filter(Boolean);
  if(!words.length)return [];
  const aliases:Record<string,string>={bangalore:'bengaluru',calcutta:'kolkata',bombay:'mumbai',madras:'chennai',gurgaon:'gurugram'};
  const terms=words.map(word=>Object.hasOwn(aliases,word)?aliases[word]:word);
  return districts.filter(place=>terms.every(term=>placeKey(place.district+' '+place.state).includes(term)))
    .sort((a,b)=>Number(placeKey(b.district).startsWith(terms[0]))-Number(placeKey(a.district).startsWith(terms[0])))
    .slice(0,5);
}
