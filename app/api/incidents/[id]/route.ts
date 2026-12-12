import {z} from 'zod';
import {authenticated,requireStaff,route,HttpError} from '../../../../lib/security/http';
import {getIncident} from '../../../../domains/review/incidents';
import {reviewResult} from '../../../../domains/review/payload';
export function GET(_request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{const {db,profile}=await authenticated();requireStaff(profile);const id=z.uuid().parse((await context.params).id);const incident=await getIncident(db,id);if(!incident)throw new HttpError(404,'Incident not found.');return reviewResult({incident});});}
