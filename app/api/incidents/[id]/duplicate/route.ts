import {z} from 'zod';
import {authenticated, checkOrigin, jsonBody, operator, result, route} from '../../../../../lib/security/http';
import {linkDuplicate} from '../../../../../domains/review/actions';
import {duplicateInput} from '../../../../../domains/review/requests';

export function POST(request: Request, context: {params: Promise<{id: string}>}) {
  return route(async () => {
    checkOrigin(request);
    const {db, profile} = await authenticated();
    operator(profile);
    const id = z.uuid().parse((await context.params).id);
    const input = await jsonBody(request, duplicateInput);
    const data = await linkDuplicate(db, id, input);
    return result(data);
  });
}
