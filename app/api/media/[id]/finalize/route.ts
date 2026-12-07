import {z} from 'zod';
import {authenticated, checkOrigin, result, route} from '../../../../../lib/security/http';
import {finalizeMedia} from '../../../../../domains/media/assets';

export function POST(request: Request, context: {params: Promise<{id: string}>}) {
  return route(async () => {
    checkOrigin(request);
    const {db} = await authenticated();
    const id = z.uuid().parse((await context.params).id);
    const data = await finalizeMedia(db, id);
    return result(data, 202);
  });
}
