import {authenticated, checkOrigin, jsonBody, result, route} from '../../../lib/security/http';
import {submitReport} from '../../../domains/reporting/intake';
import {reportInput} from '../../../domains/reporting/requests';

export function POST(request: Request) {
  return route(async () => {
    checkOrigin(request);
    const {db} = await authenticated();
    const input = await jsonBody(request, reportInput);
    const data = await submitReport(db, input);
    return result(data, 202);
  });
}
