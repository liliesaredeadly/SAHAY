import {z} from 'zod';
import {authenticated,requireStaff,route,result} from '../../../../../lib/security/http';
import {auditEntries} from '../../../../../domains/review/incidents';
export function GET(_request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{const {db,profile}=await authenticated();requireStaff(profile);const id=z.uuid().parse((await context.params).id);return result({entries:await auditEntries(db,id)});});}
