import {expect,test} from '@playwright/test';

const tileHosts = /^https:\/\/(?:[a-z]\.)?tile\.openstreetmap\.org\//;
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOaoJmQAAAAASUVORK5CYII=','base64');

test('the verified map loads identified tiles and opens the original incident source',async({page,baseURL})=>{
  const expectedReferer = new URL(baseURL!).origin + '/';
  const requests:Array<{url:string;referer:string|undefined;accepted:boolean}>=[];
  await page.route(tileHosts,async route=>{
    const request=route.request(),url=new URL(request.url()),headers=await request.allHeaders();
    const accepted=url.origin==='https://tile.openstreetmap.org' && headers.referer===expectedReferer;
    requests.push({url:request.url(),referer:headers.referer,accepted});
    // Match the provider's identification requirement rather than serving a tile
    // unconditionally: a subdomain or suppressed Referer must leave the map blank.
    await route.fulfill(accepted
      ? {status:200,contentType:'image/png',body:pixel}
      : {status:403,contentType:'text/plain',body:'Tile request identification is missing.'});
  });

  const response=await page.goto('/demo?map-regression=do-not-send-this-query');
  expect(response?.headers()['referrer-policy']).toBe('same-origin');
  await page.getByRole('button',{name:'Verified map',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Only verified coordinates.',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'1 verified locations loaded',exact:true})).toBeVisible();
  const map=page.locator('.map-canvas .leaflet-container');
  await expect(map).toBeVisible();
  await expect.poll(()=>requests.length).toBeGreaterThan(0);
  expect(requests.filter(request=>!request.accepted),'Tiles must use the canonical host and send only the website origin').toEqual([]);
  await expect.poll(()=>map.locator('img.leaflet-tile').evaluateAll(images=>
    images.some(image=>(image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth>0),
  )).toBe(true);

  await map.locator('.leaflet-interactive').click();
  await expect(map.getByText('Drinking water request',{exact:true})).toBeVisible();
  await map.getByRole('button',{name:'Review source and needs ↗',exact:true}).click();
  const review=page.getByRole('dialog',{name:'Review mapped incident',exact:true});
  await expect(review).toBeVisible();
  await expect(review.getByRole('region',{name:'Original sources'})).toContainText('Amader khabar aar drinking water dorkar, Salt Lake shelter.');
  await expect(review.getByRole('region',{name:'Humanitarian needs'})).toContainText('Food and drinking water');
});
