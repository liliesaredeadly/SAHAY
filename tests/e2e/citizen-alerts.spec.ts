import {expect,test} from '@playwright/test';

test('a citizen can choose a district, revisit its exercise bulletin, and remove the area',async({page})=>{
  await page.goto('/demo?view=citizen');
  await page.getByRole('button',{name:'Choose area'}).click();
  await page.getByText('Browse all districts',{exact:true}).click();
  await page.getByRole('combobox',{name:'State or union territory',exact:true}).selectOption('West Bengal');
  await page.getByRole('combobox',{name:'District',exact:true}).selectOption('Kolkata');
  await page.getByRole('combobox',{name:'Bulletin language',exact:true}).selectOption('bn');
  await page.getByRole('button',{name:'Save area'}).click();
  await expect(page.getByText('Demo exercise · Synthetic bulletin')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Kolkata, West Bengal'})).toBeVisible();
  await page.getByRole('button',{name:'Change area'}).click();
  await page.getByRole('button',{name:/Saved area Kolkata/}).click();
  await expect(page.getByRole('combobox',{name:'Bulletin language',exact:true})).toHaveValue('bn');
  await page.getByRole('button',{name:'Remove area and alerts'}).click();
  await expect(page.getByRole('heading',{name:'Rain warnings',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Your area Select location'})).toBeVisible();
});

test('an incident pin can be confirmed separately from an invalid, unused coordinate draft',async({page})=>{
  await page.goto('/demo?view=citizen&mode=text');
  await page.getByLabel(/What is happening/).fill('Training exercise at the community hall.');
  await page.getByRole('button',{name:'Choose incident location'}).click();
  await page.getByRole('button',{name:'Use sample location'}).click();
  await page.getByRole('button',{name:'Use this location'}).click();
  await expect(page.getByText('Pin added to the reported location.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Change incident location'}).click();
  await page.getByText('Enter coordinates',{exact:true}).click();
  await page.getByLabel('Incident latitude').fill('105');
  await page.getByLabel('Incident longitude').fill('88');
  await page.getByRole('button',{name:'Use entered coordinates'}).click();
  await expect(page.getByText('Enter valid latitude and longitude.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Submit demo report'}).click();
  await page.getByRole('link',{name:'View my reports'}).click();
  await expect(page.getByRole('listitem').filter({hasText:'Training exercise at the community hall.'})).toContainText('Reported pin (22.594000, 88.365000)');
});
