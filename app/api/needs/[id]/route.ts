import {z} from 'zod';
import {authenticated, checkOrigin, jsonBody, operator, result, route} from '../../../../lib/security/http';
import {transitionNeed} from '../../../../domains/review/actions';
import {needInput} from '../../../../domains/review/requests';

export function POST(request: Request, context: {params: Promise<{id: string}>}) {
  return route(async () => {
    checkOrigin(request);
    const {db, profile} = await authenticated();
    operator(profile);
    const id = z.uuid().parse((await context.params).id);
    const input = await jsonBody(request, needInput);
    const need = await transitionNeed(db, id, input);
    return result({need});
  });
}
