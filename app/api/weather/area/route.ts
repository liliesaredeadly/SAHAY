import {z} from 'zod';
import {authenticated,checkOrigin,HttpError,jsonBody,result,route} from '../../../../lib/security/http';
import {regionInPlace,regions} from '../../../../domains/reporting/regions';
import {nearbyWarningArea} from '../../../../domains/locations/postal';
import {resolveWeatherArea} from '../../../../domains/weather/areas';

interface AddressPart {long_name:string;types:string[];}
export function POST(request:Request) {
  return route(async()=>{
    checkOrigin(request);
    await authenticated();
    const {latitude,longitude}=await jsonBody(request,z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).strict());
    const key=process.env.GOOGLE_GEOCODING_KEY;
    async function suggestNearby() {
      const area=nearbyWarningArea(latitude,longitude);
      if(!area)throw new HttpError(422,'We could not identify your district. Search for your area instead.');
      return result(area);
    }
    if (!key) return suggestNearby();
    const url=new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.search=new URLSearchParams({latlng:latitude.toFixed(2)+','+longitude.toFixed(2),key,language:'en',result_type:'administrative_area_level_2|administrative_area_level_3'}).toString();
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000),cache:'no-store'}).catch(()=>null);
    if (!response?.ok) return suggestNearby();
    const body=await response.json();
    for (const match of body.results??[]) {
      const parts:AddressPart[]=match.address_components??[];
      const label=(type:string)=>parts.find(p=>p.types.includes(type))?.long_name;
      if (label('country')!=='India') continue;
      const region=regionInPlace(label('administrative_area_level_1'));
      const district=label('administrative_area_level_3')||label('administrative_area_level_2');
      const area=region && district && resolveWeatherArea(district,regions[region].name);
      if (area) return result({state:area.state,district:area.district});
    }
    return suggestNearby();
  });
}
