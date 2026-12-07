import {afterEach,it,expect,vi} from 'vitest';
import config from '../next.config';
afterEach(()=>vi.unstubAllEnvs());
async function csp(){const rules=await config.headers!();return rules[0].headers.find(header=>header.key==='Content-Security-Policy')!.value;}
it('does not enable eval in production',async()=>{vi.stubEnv('NODE_ENV','production');expect(await csp()).not.toContain("'unsafe-eval'");});
it('allows the debugging support required by Next development mode',async()=>{vi.stubEnv('NODE_ENV','development');expect(await csp()).toContain("'unsafe-eval'");});
