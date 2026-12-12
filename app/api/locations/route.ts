import {z} from 'zod';
import {nearbyWarningArea,searchPostal} from '../../../domains/locations/postal';
import {checkOrigin,jsonBody,result,route} from '../../../lib/security/http';

export async function GET(request:Request) {
  const query=new URL(request.url).searchParams.get('q')?.trim()??'';
  if(query.length<2||query.length>80)return Response.json({error:'Enter 2–80 characters.'},{status:400});
  try {return Response.json({places:await searchPostal(query)},{headers:{'Cache-Control':'private, max-age=120'}});}
  catch {return Response.json({error:'Postal directory unavailable.'},{status:503});}
}

export function POST(request:Request) {
  return route(async()=>{
    checkOrigin(request);
    const {latitude,longitude}=await jsonBody(request,z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).strict());
    const area=nearbyWarningArea(latitude,longitude);
    return area?result(area):result({error:'Choose the district for this pin.'},422);
  });
}
