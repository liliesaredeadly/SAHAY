import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {authenticated, checkOrigin, jsonBody, operator, result, route} from '../../../../lib/security/http';
import {submitBulkReports} from '../../../../domains/reporting/intake';
import {bulkReportInput} from '../../../../domains/reporting/requests';

export function POST(request: Request) {
  return route(async () => {
    checkOrigin(request);
    const {db, profile} = await authenticated();
    operator(profile);
    const batch = z.uuid().parse(request.headers.get('Idempotency-Key') ?? randomUUID());
    const input = await jsonBody(request, bulkReportInput);
    return result(await submitBulkReports(db, batch, input), 202);
  });
}
