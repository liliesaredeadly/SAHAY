import {z} from 'zod';
import {authenticated, result, route} from '../../../../../lib/security/http';
import {readTranslations} from '../../../../../domains/reporting/intake';

export function GET(_request: Request, context: {params: Promise<{id: string}>}) {
  return route(async () => {
    const {db} = await authenticated();
    const id = z.uuid().parse((await context.params).id);
    const translations = await readTranslations(db, id);
    return result({translations});
  });
}
