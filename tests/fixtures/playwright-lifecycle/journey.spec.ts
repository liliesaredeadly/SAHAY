import {expect,test} from '@playwright/test';

test('an actual worker retains its assertion failure and closes its remote connection',async({page})=>{
  await page.goto('/demo');
  await expect(page.getByRole('main')).toBeVisible();
  console.log(JSON.stringify({kind:'lifecycle_worker',stage:'ready',case:process.env.SAHAY_E2E_LIFECYCLE_CASE}));
  if(process.env.SAHAY_E2E_LIFECYCLE_CASE==='assertion'){
    expect('synthetic actual worker result','Synthetic owned-runner assertion').toBe('intentionally different');
  }
  if(process.env.SAHAY_E2E_LIFECYCLE_CASE==='timeout')await new Promise(()=>{});
});
