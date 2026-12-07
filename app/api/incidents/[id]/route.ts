import {z} from 'zod';
import {authenticated,route,result,HttpError} from '../../../../lib/security/http';
import {getIncident} from '../../../../domains/review/incidents';
export function GET(_request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{const {db}=await authenticated();const id=z.uuid().parse((await context.params).id);const incident=await getIncident(db,id);if(!incident)throw new HttpError(404,'Incident not found.');return result({incident});});}
