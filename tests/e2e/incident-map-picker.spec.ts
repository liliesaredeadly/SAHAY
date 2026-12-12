import {expect,test} from '@playwright/test';

const tiles = 'https://tile.openstreetmap.org/**';
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOaoJmQAAAAASUVORK5CYII=','base64');

test('tap or click, adjust and confirm an incident pin before submitting',async({page,isMobile})=>{
  await page.route(tiles,route=>route.fulfill({contentType:'image/png',body:pixel}));
  await page.goto('/demo?view=citizen&mode=text');
  await page.getByLabel(/What is happening/).fill('Exercise report about the footbridge.');
  const landmark=page.getByPlaceholder('Leave blank if unknown');
  await landmark.fill('Footbridge');
  await page.getByRole('button',{name:/^(Choose|Change) incident location$/}).click();
  const open=page.getByRole('button',{name:'Select on map',exact:true});
  await open.click();
  const dialog=page.getByRole('dialog',{name:'Select incident location'});
  const map=dialog.getByRole('region',{name:'Incident location map'});
  const confirm=dialog.getByRole('button',{name:'Confirm pin'});
  await expect(confirm).toBeDisabled();
  await expect(map.locator('img.leaflet-tile-loaded').first()).toBeVisible();
  async function pick(x:number,y:number) {
    const options={position:{x,y}};
    if(isMobile)await map.tap(options);else await map.click(options);
  }
  await pick(100,100);
  const selected=dialog.getByText(/^Selected pin ·/);
  const original=await selected.innerText();
  await pick(155,125);
  await expect(selected).not.toHaveText(original);
  const coords=(await selected.innerText()).replace('Selected pin · ','');
  await expect(landmark).toHaveValue('Footbridge');
  await confirm.click();
  const reported='Footbridge · Reported pin ('+coords+')';
  await expect(landmark).toHaveValue(reported);
  const reopen=page.getByRole('button',{name:'Change incident location'});
  await expect(reopen).toBeFocused();
  await reopen.click();
  await open.click();
  await expect(selected).toHaveText('Selected pin · '+coords);
  await pick(100,100);
  await expect(selected).not.toHaveText('Selected pin · '+coords);
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await page.keyboard.press('Escape');
  await expect(landmark).toHaveValue(reported);
  await page.getByRole('button',{name:'Submit demo report'}).click();
  await page.getByRole('link',{name:'View my reports'}).click();
  const receipt=page.getByRole('listitem').filter({hasText:'Exercise report about the footbridge.'});
  await expect(receipt).toContainText(reported);
  await expect(receipt).toContainText('Awaiting review');
});

test('a keyboard user can mark the center on a loaded map',async({page})=>{
  await page.route(tiles,route=>route.fulfill({contentType:'image/png',body:pixel}));
  await page.goto('/demo?view=citizen&mode=text');
  await page.getByRole('button',{name:/^(Choose|Change) incident location$/}).click();
  await page.getByRole('button',{name:'Select on map'}).click();
  const dialog=page.getByRole('dialog',{name:'Select incident location'});
  const map=dialog.getByRole('region',{name:'Incident location map'});
  await expect(map.locator('img.leaflet-tile-loaded').first()).toBeVisible();
  await map.focus();
  await map.press('ArrowRight');
  await map.press('Enter');
  await dialog.getByRole('button',{name:'Confirm pin'}).click();
  await expect(page.getByPlaceholder('Leave blank if unknown')).toHaveValue(/^Reported pin \(/);
});

test('dragging the map selects the point under the fixed pin',async({page})=>{
  await page.route(tiles,route=>route.fulfill({contentType:'image/png',body:pixel}));
  await page.goto('/demo?view=citizen&mode=text');
  await page.getByRole('button',{name:'Choose incident location'}).click();
  await page.getByRole('button',{name:'Select on map'}).click();
  const dialog=page.getByRole('dialog',{name:'Select incident location'});
  const map=dialog.getByRole('region',{name:'Incident location map'});
  await expect(map.locator('img.leaflet-tile-loaded').first()).toBeVisible();
  const box=await map.boundingBox();
  if(!box)throw Error('Map missing');
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+58,y+24,{steps:12});
  await page.mouse.up();
  await expect(dialog.getByText(/^Selected pin ·/)).toBeVisible();
  await dialog.getByRole('button',{name:'Confirm pin'}).click();
  await expect(page.getByPlaceholder('Leave blank if unknown')).toHaveValue(/^Reported pin \(/);
});

test('a blank map cannot add a pin and the landmark remains usable',async({page})=>{
  await page.route(tiles,route=>route.abort());
  await page.goto('/demo?view=citizen&mode=media');
  await page.getByRole('button',{name:/^(Choose|Change) incident location$/}).click();
  await page.getByRole('button',{name:'Select on map'}).click();
  const dialog=page.getByRole('dialog',{name:'Select incident location'});
  await expect(dialog.getByText('Some map tiles could not load.',{exact:false})).toBeVisible();
  const map=dialog.getByRole('region',{name:'Incident location map'});
  await map.focus();
  await map.press('ArrowRight');
  await map.press('Enter');
  await expect(dialog.getByRole('button',{name:'Confirm pin'})).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Escape');
  const landmark=page.getByPlaceholder('Leave blank if unknown');
  await expect(landmark).toHaveValue('');
  await landmark.fill('Bridge near the market');
  await expect(landmark).toHaveValue('Bridge near the market');
});
