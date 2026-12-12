import {z} from 'zod';
import {authenticated,requireStaff,route} from '../../../../../lib/security/http';
import {auditEntries} from '../../../../../domains/review/incidents';
import {reviewResult} from '../../../../../domains/review/payload';
export function GET(request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{const {db,profile}=await authenticated();requireStaff(profile);const id=z.uuid().parse((await context.params).id);return reviewResult(await auditEntries(db,id,new URL(request.url).searchParams.get('cursor')));});}
