import {authenticated,requireStaff,route,result,dbError} from '../../../lib/security/http';
import {listIncidents} from '../../../domains/review/incidents';
export function GET(request:Request){return route(async()=>{const {db,profile}=await authenticated();requireStaff(profile);const cursor=new URL(request.url).searchParams.get('cursor');const data=await listIncidents(db,cursor,profile.role==='field_viewer',new URL(request.url).searchParams.get('filter'));const {data:stats,error}=await db.rpc('dashboard_stats');dbError(error);return result({...data,profile,stats});});}
