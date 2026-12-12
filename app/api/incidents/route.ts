import {authenticated,requireStaff,route,dbError} from '../../../lib/security/http';
import {listIncidents} from '../../../domains/review/incidents';
import {parseQueueQuery} from '../../../domains/review/query';
import {z} from 'zod';
import {reviewResult} from '../../../domains/review/payload';
export function GET(request:Request){return route(async()=>{const {db,profile}=await authenticated();requireStaff(profile);const params=new URL(request.url).searchParams;const ids=params.get('ids');const data=await listIncidents(db,ids?null:params.get('cursor'),false,parseQueueQuery(params),ids?z.array(z.uuid()).min(1).max(100).parse(ids.split(',')):undefined);if(ids)return reviewResult({...data,profile});const {data:stats,error}=await db.rpc('dashboard_stats');dbError(error);return reviewResult({...data,profile,stats});});}
