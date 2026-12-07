import {z} from 'zod';
import {authenticated,route,result,dbError,checkOrigin} from '../../../../../lib/security/http';
export function POST(request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{checkOrigin(request);const {db}=await authenticated();const id=z.uuid().parse((await context.params).id);const {data,error}=await db.rpc('finalize_media',{p_media_id:id});dbError(error);return result(data,202);});}
