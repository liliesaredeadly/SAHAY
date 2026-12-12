import {z} from 'zod';
import {authenticated,checkOrigin,dbError,HttpError,jsonBody,result,route} from '../../../../../lib/security/http';

// An explicit POST records access. The private source is never prefetched with a feed.
export function POST(request:Request,context:{params:Promise<{id:string}>}) {
  return route(async()=>{
    checkOrigin(request);
    const {db,profile}=await authenticated();
    if(!['citizen','operator','administrator'].includes(profile.role))throw new HttpError(403,'Your role cannot open private originals.');
    await jsonBody(request,z.object({}).strict(),1024);
    const id=z.uuid().parse((await context.params).id);
    const {data,error}=await db.rpc('read_private_report_source',{p_report_id:id});
    dbError(error);
    return result(data);
  });
}
