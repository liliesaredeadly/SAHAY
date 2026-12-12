import {defineConfig,devices} from '@playwright/test';

const owned=process.env.SAHAY_E2E_OWNED==='1';
const origin=owned?process.env.SAHAY_E2E_ORIGIN!:'http://127.0.0.1:3000';
const endpoint=owned?process.env.SAHAY_E2E_WS_ENDPOINT:undefined;
if(owned){
  const local=new URL(origin),browser=new URL(endpoint!);
  if(local.protocol!=='http:'||local.hostname!=='127.0.0.1'||!local.port||local.username||local.password||local.pathname!=='/'||local.search||local.hash
    ||browser.protocol!=='ws:'||browser.hostname!=='127.0.0.1'||!browser.port||browser.username||browser.password)throw new Error('Owned E2E requires local server and browser endpoints');
}
export default defineConfig({
  testDir:'./tests/e2e',fullyParallel:false,workers:1,reporter:'list',
  use:{baseURL:origin,channel:process.env.CI?undefined:'chrome',trace:'retain-on-failure',
    connectOptions:owned?{wsEndpoint:endpoint!,timeout:15_000}:undefined},
  projects:[{name:'desktop',use:{...devices['Desktop Chrome']}},{name:'mobile',use:{...devices['Pixel 7'],defaultBrowserType:'chromium'}}],
  webServer:owned?undefined:{command:'npm run start',url:origin+'/api/health',reuseExistingServer:!process.env.CI,timeout:60000},
});
