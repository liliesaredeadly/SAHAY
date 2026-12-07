import {it,expect} from 'vitest';
import {z} from 'zod';
import {bulkItemKey} from '../domains/reporting/idempotency';
it('deduplicates retrying the same batch item while preserving separate identical source messages',()=>{const batch=crypto.randomUUID();const first=bulkItemKey(batch,0,'help');expect(z.uuid().safeParse(first).success).toBe(true);expect(bulkItemKey(batch,0,'help')).toBe(first);expect(bulkItemKey(batch,1,'help')).not.toBe(first);expect(bulkItemKey(batch,0,'corrected report')).not.toBe(first);expect(bulkItemKey(crypto.randomUUID(),0,'help')).not.toBe(first);});
