import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {authenticated, checkOrigin, HttpError, jsonBody, operator, result, route} from '../../../../lib/security/http';
import {submitBulkReports} from '../../../../domains/reporting/intake';
import {bulkReportInput} from '../../../../domains/reporting/requests';
import {BULK_BODY_TOO_LARGE, MAX_BULK_BODY_BYTES} from '../../../../domains/reporting/bulk-payload';

export function POST(request: Request) {
  return route(async () => {
    checkOrigin(request);
    const {db, profile} = await authenticated();
    operator(profile);
    const batch = z.uuid().parse(request.headers.get('Idempotency-Key') ?? randomUUID());
    const input = await jsonBody(request, bulkReportInput, MAX_BULK_BODY_BYTES).catch(error => {
      if (error instanceof HttpError && error.status === 413) throw new HttpError(413, BULK_BODY_TOO_LARGE);
      throw error;
    });
    return result(await submitBulkReports(db, batch, input), 202);
  });
}
