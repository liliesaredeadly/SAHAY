import {it,expect} from 'vitest';
import {authRedirectPath} from '../lib/security/redirect';
it('allows only the two intended in-app authentication destinations',()=>{expect(authRedirectPath('/reset-password')).toBe('/reset-password');expect(authRedirectPath('/dashboard')).toBe('/dashboard');for(const path of ['/\t/evil.example','//evil.example','/\\evil.example','https://evil.example','/%0a/evil.example',null])expect(authRedirectPath(path)).toBe('/dashboard');});
