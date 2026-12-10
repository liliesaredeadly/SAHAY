import {expect,it,vi} from 'vitest';
import {POST as submit} from '../app/api/reports/route';
import {POST as register} from '../app/api/media/route';
import {POST as finalize} from '../app/api/media/[id]/finalize/route';

const {rpc} = vi.hoisted(() => ({rpc:vi.fn()}));
vi.mock('../lib/security/http',async original => ({
  ...await original<typeof import('../lib/security/http')>(),
  authenticated:async () => ({db:{rpc},profile:{id:'current-user'}}),
}));
it('refuses stale-account replay before any report, registration or finalize mutation',async () => {
  const post = () => new Request('https://example.test/api/reports',{
    method:'POST',headers:{Origin:'https://example.test','X-Submission-Owner':'previous-user','Content-Type':'application/json'},body:'{}',
  });
  for (const response of [await submit(post()),await register(post()),await finalize(post(),{params:Promise.resolve({id:crypto.randomUUID()})})]) {
    expect(response.status).toBe(403);
  }
  expect(rpc).not.toHaveBeenCalled();
});
