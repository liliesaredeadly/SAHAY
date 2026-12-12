import {z} from 'zod';
import {authenticated,operator,route} from '../../../../lib/security/http';
import {operationsAuditEntries} from '../../../../domains/review/incidents';
import {reviewResult} from '../../../../domains/review/payload';
export function GET(request:Request){return route(async()=>{const {db,profile}=await authenticated();operator(profile);const params=new URL(request.url).searchParams,scope=z.enum(['resources','settings']).parse(params.get('scope')??'resources'),resource=params.get('resource');return reviewResult(await operationsAuditEntries(db,resource?z.uuid().parse(resource):null,scope,params.get('cursor')));});}
