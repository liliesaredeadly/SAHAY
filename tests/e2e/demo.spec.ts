import {test,expect} from '@playwright/test';
test('the synthetic queue works and the control room requires access',async({page},testInfo)=>{
 await page.goto('/demo');await expect(page.getByText(/synthetic/i).first()).toBeVisible();await expect(page.getByText('SAHAY is an AI-powered disaster-response decision-support prototype.',{exact:false}).first()).toBeVisible();
 await expect(page.getByRole('main')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 await page.getByText('Operational overview',{exact:true}).click();
 await expect(page.getByRole('list',{name:'Humanitarian need distribution'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 await page.getByText('Operational overview',{exact:true}).click();
 await page.screenshot({path:'.data/sahay-'+testInfo.project.name+'.png',fullPage:true});
 await page.getByRole('article',{name:'Water rising near school'}).getByRole('button',{name:'Review report'}).click();
 await page.getByLabel('Status for Rescue support',{exact:true}).selectOption('RESOLVED');
 await page.getByLabel('Notes for Rescue support',{exact:true}).fill('Synthetic field-team confirmation of rescue completion.');
 await page.getByRole('button',{name:'Update Rescue support',exact:true}).click();
 await expect(page.getByLabel('Status for Immediate safety assessment',{exact:true})).toHaveValue('OPEN');
 const {configured}=await (await page.request.get('/api/config')).json();
 await page.goto('/dashboard');
 await expect(page).toHaveURL(configured?'/login':'/setup');
 if(!configured)await expect(page.getByText('Connect Supabase',{exact:true})).toBeVisible();
});
test('sign-in is enabled only when the workspace is configured',async({page})=>{
 const {configured}=await (await page.request.get('/api/config')).json();
 await page.goto('/login');
 const submit=page.getByRole('button',{name:'Sign in to your workspace'});
 if(configured) {
   await expect(submit).toBeEnabled();
 } else {
   await expect(submit).toBeDisabled();
   await expect(page.getByText(/Connect Supabase to enable secure accounts/)).toBeVisible();
 }
});

test('health and configuration disclose no secrets',async({request})=>{
 const health=await request.get('/api/health');
 expect(health.ok()).toBe(true);
 const config=await request.get('/api/config');
 const flags=await config.json();
 expect(flags).toEqual({configured:expect.any(Boolean),aiConfigured:expect.any(Boolean)});
 const data=await request.get('/api/incidents');
 expect(data.status()).toBe(flags.configured?401:503);
 expect(await data.text()).not.toMatch(/service_role|MODEL_API_KEY|Bearer/i);
});
