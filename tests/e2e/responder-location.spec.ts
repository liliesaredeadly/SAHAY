import {expect, test} from '@playwright/test';

test('the control room shares, updates and stops a fictional team position on a citizen receipt', async ({page}) => {
  const source = 'Training report about the flooded school lane.';
  await page.route('https://tile.openstreetmap.org/**', route => route.abort());
  await page.goto('/demo?view=citizen&mode=text');
  await page.getByLabel(/What is happening/).fill(source);
  await page.getByRole('button', {name: 'Submit demo report'}).click();
  await page.getByRole('link', {name: 'View my reports'}).click();

  const receipt = page.getByRole('listitem').filter({hasText: source});
  const viewer = receipt.getByRole('button', {name: 'Private responding team location'});
  const mapsLink = receipt.getByRole('link', {name: /Open team position in Google Maps/});
  const editor = page.getByRole('button', {name: 'Share responding team location'});
  const confirmation = page.getByRole('checkbox', {name: 'I confirmed this team is responding'});

  async function openEditor() {
    await page.getByRole('link', {name: 'Control room demo'}).click();
    await page.getByRole('article').filter({hasText: source}).getByRole('button', {name: 'Review report'}).click();
    await page.getByRole('button',{name:'Manage rescue assignment'}).click();
    await editor.click();
  }

  async function openReceipt() {
    await page.keyboard.press('Escape');
    await page.getByRole('link', {name: 'Citizen dashboard', exact: true}).click();
    await receipt.getByRole('button',{name:'Private rescue tracking'}).click();
    await viewer.click();
  }

  await receipt.getByRole('button',{name:'Private rescue tracking'}).click();
  await viewer.click();
  await expect(receipt.getByText(/No responding team location is currently shared/)).toBeVisible();

  await openEditor();
  await page.getByRole('button', {name: 'Select on map'}).click();
  const map = page.getByRole('dialog', {name: 'Select responding team location'});
  await expect(map.getByRole('region', {name: 'Responding team location map'})).toBeVisible();
  await expect(map.getByRole('button', {name: /Center map on my phone/})).toHaveCount(0);
  await expect(map.getByText(/Some map tiles could not load/)).toContainText('enter coordinates');
  await map.getByRole('button', {name: 'Cancel'}).click();
  await page.getByLabel('Team name').fill('Training River Team');
  await page.getByLabel('Latitude', {exact: true}).fill('22.57');
  await page.getByLabel('Longitude', {exact: true}).fill('88.36');
  const share = page.getByRole('button', {name: 'Share location', exact: true});
  await expect(share).toBeDisabled();
  await confirmation.check();
  await share.click();
  await expect(page.getByText('Team location shared.')).toBeVisible();

  await openReceipt();
  await expect(receipt.getByText('Training River Team')).toBeVisible();
  await expect(receipt.getByText('On the way', {exact: true})).toBeVisible();
  await expect(receipt.getByText(/Control-room update/)).toBeVisible();
  await expect(mapsLink).toHaveAttribute('href', /22\.57%2C88\.36/);

  await openEditor();
  await expect(page.getByLabel('Team name')).toHaveValue('Training River Team');
  await page.getByLabel('Team status').selectOption('arrived');
  await page.getByLabel('Longitude', {exact: true}).fill('88.37');
  await confirmation.check();
  await page.getByRole('button', {name: 'Update location', exact: true}).click();
  await expect(page.getByText('Team location updated.')).toBeVisible();

  await openReceipt();
  await expect(receipt.getByText('Arrived', {exact: true})).toBeVisible();
  await expect(mapsLink).toHaveAttribute('href', /22\.57%2C88\.37/);

  await openEditor();
  await page.getByRole('button', {name: 'Stop sharing', exact: true}).click();
  await expect(page.getByText('Team location sharing stopped.')).toBeVisible();
  await openReceipt();
  await expect(receipt.getByText(/No responding team location is currently shared/)).toBeVisible();
  await expect(mapsLink).toHaveCount(0);
});
