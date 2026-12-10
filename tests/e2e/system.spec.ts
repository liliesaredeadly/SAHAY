import {expect,test} from '@playwright/test';

test('the feed links to system status and distinguishes simulation from live telemetry',async({page})=>{
  await page.goto('/demo');
  await page.getByRole('navigation',{name:'Operations tools'}).getByRole('link',{name:'System status'}).click();
  await expect(page.getByRole('heading',{name:'System status'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Synthetic demo'})).toBeVisible();
  await page.getByRole('link',{name:'Return to incident feed'}).click();
  await expect(page.getByRole('heading',{name:'Incident feed'})).toBeVisible();
});
