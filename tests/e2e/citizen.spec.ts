import {expect, test} from '@playwright/test';

test('a citizen can submit a report and see the operator’s review outcome', async ({page}) => {
  const source = 'Synthetic exercise: school lane needs drinking water.';
  await page.goto('/demo');
  await page.getByRole('link', {name:'Citizen dashboard', exact:true}).click();
  await expect(page.getByRole('heading', {name:'No reports yet'})).toBeVisible();
  await page.getByRole('link', {name:'Write a report'}).click();
  await expect(page.getByRole('button', {name:'Bulk messages'})).toHaveCount(0);
  await page.getByLabel(/What is happening/).fill(source);
  await page.getByRole('button', {name:'Submit demo report'}).click();
  await page.getByRole('link', {name:'View my reports'}).click();
  const receipt = page.getByRole('listitem').filter({hasText:source});
  await expect(receipt).toContainText('Awaiting review');
  await expect(receipt).toContainText('Location unknown');
  await page.getByRole('link', {name:'Control room demo'}).click();
  const card = page.getByRole('article').filter({hasText:source});
  await card.getByRole('button', {name:'Review report'}).click();
  await page.getByRole('button', {name:'Reject incident'}).click();
  const dialog = page.getByRole('dialog', {name:'Reject incident'});
  await dialog.getByLabel('Reason / operator notes').fill('Training exercise completed.');
  await dialog.getByRole('button', {name:'Confirm rejection'}).click();
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('link', {name:'Citizen dashboard', exact:true}).click();
  await expect(receipt).toContainText('Rejected');
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByText('Training exercise completed.')).toHaveCount(0);
});

test('citizen media entry works on a compact screen and live routes are private', async ({page}) => {
  await page.setViewportSize({width:320,height:720});
  await page.goto('/demo?view=citizen');
  await page.getByRole('link', {name:'Add media'}).click();
  await expect(page.getByRole('button', {name:'Record video'})).toBeVisible();
  await page.getByLabel('Choose source attachments').setInputFiles('public/field/river-study.mp4');
  await page.getByRole('button', {name:'Submit demo report'}).click();
  await page.getByRole('link', {name:'View my reports'}).click();
  await expect(page.getByRole('listitem')).toContainText('1 attachment');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  const {configured}=await (await page.request.get('/api/config')).json();
  const destination=configured?'/login':'/setup';
  for(const path of ['/citizen','/citizen/report']) {
    await page.goto(path);
    await expect(page).toHaveURL(destination);
  }
});
