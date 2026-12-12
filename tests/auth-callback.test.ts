import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {GET} from '../app/api/auth/callback/route';

const {exchangeCodeForSession} = vi.hoisted(() => ({exchangeCodeForSession: vi.fn()}));
vi.mock('../lib/supabase/server', () => ({createClient: async () => ({auth: {exchangeCodeForSession}})}));

const publicOrigin = 'https://sahay-web-production.up.railway.app';

beforeEach(() => {
  vi.stubEnv('APP_ORIGIN', publicOrigin);
  exchangeCodeForSession.mockReset().mockResolvedValue({error: null});
});
afterEach(() => vi.unstubAllEnvs());

it.each(['/dashboard', '/reset-password'])('returns %s on the configured public origin after exchanging a code', async next => {
  const response = await GET(new Request(`https://0.0.0.0:3000/api/auth/callback?code=disposable-code&next=${next}`));
  expect(response.headers.get('location')).toBe(publicOrigin + next);
  expect(exchangeCodeForSession).toHaveBeenCalledWith('disposable-code');
});

it('returns failed exchanges to the public sign-in page', async () => {
  exchangeCodeForSession.mockResolvedValue({error: {code: 'invalid_code'}});
  const response = await GET(new Request('https://0.0.0.0:3000/api/auth/callback?code=expired'));
  expect(response.headers.get('location')).toBe(publicOrigin + '/login?error=auth_callback');
});

it('returns callbacks without a code to the public sign-in page', async () => {
  const response = await GET(new Request('https://0.0.0.0:3000/api/auth/callback'));
  expect(response.headers.get('location')).toBe(publicOrigin + '/login?error=auth_callback');
  expect(exchangeCodeForSession).not.toHaveBeenCalled();
});

it.each(['https://evil.example', '//evil.example', '/\\evil.example'])('keeps unsafe next %s on the public dashboard', async next => {
  const url = new URL('https://0.0.0.0:3000/api/auth/callback?code=disposable-code');
  url.searchParams.set('next', next);
  const response = await GET(new Request(url, {headers: {'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http'}}));
  expect(response.headers.get('location')).toBe(publicOrigin + '/dashboard');
});

it('uses the request origin for local development without a configured origin', async () => {
  vi.stubEnv('APP_ORIGIN', '');
  const response = await GET(new Request('http://127.0.0.1:3001/api/auth/callback?code=disposable-code&next=/reset-password', {headers: {'x-forwarded-host': 'evil.example'}}));
  expect(response.headers.get('location')).toBe('http://127.0.0.1:3001/reset-password');
});
