import {authenticated, checkOrigin, dbError, HttpError, jsonBody, operator, result, route} from '../../../lib/security/http';
import {processingOverview, retryCommand} from '../../../domains/operations/status';
import {requestMetrics} from '../../../lib/operations/metrics';

export function GET() {
  return route(async () => {
    const {db,profile} = await authenticated();
    operator(profile);
    const {data,error} = await db.rpc('processing_overview');
    dbError(error);
    const parsed = processingOverview.safeParse(data);
    if (!parsed.success) throw new HttpError(503,'The processing monitor returned incomplete data.');
    return result({...parsed.data,web:requestMetrics.snapshot()});
  });
}

export function POST(request: Request) {
  return route(async () => {
    checkOrigin(request);
    const {db,profile} = await authenticated();
    operator(profile);
    const command = await jsonBody(request,retryCommand);
    const {error} = await db.rpc('requeue_failed_job',{p_job_id:command.jobId,p_generation:command.generation});
    dbError(error);
    return result({accepted:true},202);
  });
}
