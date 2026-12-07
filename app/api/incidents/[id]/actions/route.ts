import {z} from 'zod';
import {authenticated,operator,route,result,dbError,checkOrigin,jsonBody} from '../../../../../lib/security/http';
import {reviewInput} from '../../../../../lib/validation/requests';
import {maskPii} from '../../../../../packages/core/src/pipeline';
import {maskStrings} from '../../../../../lib/security/pii';
export function POST(request:Request,context:{params:Promise<{id:string}>}){return route(async()=>{checkOrigin(request);const {db,profile}=await authenticated();operator(profile);const id=z.uuid().parse((await context.params).id);const input=await jsonBody(request,reviewInput);const fields:Record<string,string>={disasterDomain:'disaster_domain',reportedLocation:'reported_location',affectedPeople:'affected_people'};const changes=Object.fromEntries(Object.entries(maskStrings(input.changes??{})).map(([k,v])=>[fields[k]??k,v]));const {data,error}=await db.rpc('review_incident',{p_incident_id:id,p_version:input.version,p_action:input.action,p_changes:changes,p_notes:input.notes?maskPii(input.notes):null});dbError(error);return result({incident:data});});}
