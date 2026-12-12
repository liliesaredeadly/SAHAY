import {authenticated,operator,checkOrigin,jsonBody,route,dbError,HttpError} from '../../../../lib/security/http';
import {queueQuerySchema} from '../../../../domains/review/query';
import {listExportIncidents} from '../../../../domains/review/incidents';
import {exportCsv} from '../../../../domains/review/export';
export function POST(request:Request){return route(async()=>{
 checkOrigin(request);const {db,profile}=await authenticated();operator(profile);const query=await jsonBody(request,queueQuerySchema);
 const incidents=[];let cursor:string|null=null;
 do{const page=await listExportIncidents(db,cursor,query);incidents.push(...page.incidents);cursor=page.nextCursor;if(incidents.length>1000||incidents.length===1000&&cursor)throw new HttpError(400,'Narrow the filters to export at most 1,000 incidents.');}while(cursor);
 const csv=exportCsv(incidents);
 const {error}=await db.rpc('record_review_export',{p_scope:query,p_rows:incidents.length});dbError(error);
 return new Response(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="sahay-incidents.csv"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
});}
