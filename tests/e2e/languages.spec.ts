import {expect, test} from '@playwright/test';

test('reads English, Hindi and the regional language beside each original report', async ({page}) => {
  await page.goto('/demo');
  for (const [title, locale, sample] of [
    ['Water rising near school','bn','নৌকা দরকার'],
    ['Blocked road','mr','रस्ता बंद आहे'],
  ]) {
    await page.getByRole('article',{name:title}).getByRole('button',{name:'Review report'}).click();
    const detail=page.getByRole('region',{name:'Incident detail'});
    await detail.getByText('Read translations',{exact:false}).first().click();
    await expect(detail.locator('blockquote[lang="en"]')).toBeVisible();
    await expect(detail.locator('blockquote[lang="hi"]')).toBeVisible();
    await expect(detail.locator('blockquote[lang="'+locale+'"]')).toContainText(sample);
    const close=page.getByRole('button',{name:'Close review incident'});
    if (await close.isVisible()) await close.click();
  }
  await page.getByRole('button',{name:'New report',exact:true}).click();
  await page.getByLabel('State or union territory for translation').selectOption('MH');
  await expect(page.getByLabel('Regional reading language').locator('option:checked')).toHaveText('State default · Marathi');
});
