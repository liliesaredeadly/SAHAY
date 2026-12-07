import {z} from 'zod';
import {authenticated, route, result, dbError, HttpError} from '../../../../../lib/security/http';

export function GET(_request: Request, context: {params: Promise<{id: string}>}) {
  return route(async () => {
    const {db} = await authenticated();
    const id = z.uuid().parse((await context.params).id);
    const {data, error} = await db.from('original_reports').select('translations').eq('id', id).maybeSingle();
    dbError(error);
    if (!data) throw new HttpError(404, 'Report not found.');
    return result({translations: data.translations});
  });
}
