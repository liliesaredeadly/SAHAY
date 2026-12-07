import {z} from 'zod';
import {authenticated, checkOrigin, result, route} from '../../../../lib/security/http';
import {cancelMedia, getPlayback} from '../../../../domains/media/assets';

type Context = {params: Promise<{id: string}>};

export function GET(_request: Request, context: Context) {
  return route(async () => {
    const {db} = await authenticated();
    const id = z.uuid().parse((await context.params).id);
    return result(await getPlayback(db, id));
  });
}

export function DELETE(request: Request, context: Context) {
  return route(async () => {
    checkOrigin(request);
    const {db} = await authenticated();
    const id = z.uuid().parse((await context.params).id);
    return result(await cancelMedia(db, id));
  });
}
