import {z} from 'zod';
import {authenticated,requireStaff,route,HttpError} from '../../../../../lib/security/http';
import {linkedSourcePage} from '../../../../../domains/review/incidents';
import {reviewResult} from '../../../../../domains/review/payload';
export function GET(request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{const {db,profile}=await authenticated();requireStaff(profile);const id=z.uuid().parse((await context.params).id),after=new URL(request.url).searchParams.get('cursor'),page=await linkedSourcePage(db,id,after?z.uuid().parse(after):null);if(!page)throw new HttpError(404,'Incident not found.');return reviewResult(page);});}
