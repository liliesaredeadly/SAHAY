import {expect,test} from '@playwright/test';

const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOaoJmQAAAAASUVORK5CYII=','base64');
const tiles=/^https:\/\/(?:[a-z]\.)?tile\.openstreetmap\.org\//;

test.beforeEach(async({page})=>{
  await page.addInitScript(()=>{
    (window as any).__gpsRequests=0;
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
      watchPosition:()=>{(window as any).__gpsRequests++;throw new Error('Demo must not request device GPS');},
      getCurrentPosition:()=>{(window as any).__gpsRequests++;throw new Error('Demo must not request device GPS');},
      clearWatch:()=>{},
    }});
  });
});

test('both parties explicitly share fictional GPS and the victim separately grants and revokes team access',async({page,context,baseURL})=>{
  // This journey waits for several separate five-second cross-actor polling cycles.
  test.setTimeout(60_000);
  const identified:boolean[]=[];
  await page.route(tiles,async route=>{
    const headers=await route.request().allHeaders();
    const accepted=new URL(route.request().url()).origin==='https://tile.openstreetmap.org' && headers.referer===new URL(baseURL!).origin+'/';
    identified.push(accepted);
    await route.fulfill({status:accepted?200:403,contentType:'image/png',body:pixel});
  });
  await page.goto('/demo?view=rescue&private-check=do-not-send');
  const victim=page.getByRole('region',{name:'Victim demo'});
  const rescuer=page.getByRole('region',{name:'Responder demo'});
  await victim.getByRole('button',{name:'Private rescue tracking'}).click();
  await rescuer.getByRole('button',{name:/Synthetic rescue at the school/}).click();
  await expect(rescuer.getByRole('heading',{name:'Verified incident destination'})).toBeVisible();
  await expect(rescuer.getByRole('heading',{name:'Report owner GPS'})).toHaveCount(0);
  expect(identified).toHaveLength(0);
  await rescuer.getByRole('button',{name:'Start sharing my location'}).click();
  await expect(rescuer.getByRole('button',{name:'Stop sharing my location'})).toBeVisible();
  await expect(rescuer.getByText('Current',{exact:true})).toBeVisible();

  await victim.getByRole('button',{name:'Private reporter location'}).click();
  await victim.getByRole('button',{name:'Share live for 15 minutes'}).click();
  await expect(victim.getByText('Live location shared',{exact:true})).toBeVisible();
  const grant=victim.getByRole('button',{name:'Allow Training River Team to see my location'});
  await expect(grant).toBeVisible();
  await expect(rescuer.getByRole('heading',{name:'Report owner GPS'})).toHaveCount(0);
  await grant.click();
  await expect(victim.getByRole('button',{name:'Remove team access'})).toBeVisible();
  await expect(rescuer.getByRole('heading',{name:'Report owner GPS'})).toBeVisible({timeout:10_000});
  await rescuer.getByRole('button',{name:'Load private map'}).click();
  const map=rescuer.locator('.rescue-map .leaflet-container');
  await expect(map).toBeVisible();
  await expect.poll(()=>identified.length).toBeGreaterThan(0);
  expect(identified.every(Boolean)).toBe(true);
  await expect(map.getByText('Report owner',{exact:true})).toBeVisible();
  const labels=await map.locator('.leaflet-tooltip').evaluateAll(nodes=>nodes.map(node=>{
    const bounds=node.getBoundingClientRect();return {width:bounds.width,height:bounds.height};
  }));
  expect(labels).toHaveLength(2);
  for(const label of labels){expect(label.width).toBeGreaterThan(60);expect(label.height).toBeLessThan(45);}
  const renderer=await map.locator('.leaflet-overlay-pane > svg').evaluate(node=>({width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height}));
  expect(renderer.width).toBeGreaterThan(100);expect(renderer.height).toBeGreaterThan(100);
  await rescuer.getByRole('combobox',{name:'Rescue status',exact:true}).selectOption('arrived');
  await rescuer.getByRole('button',{name:'Save status'}).click();
  await expect(victim.getByText('Arrived',{exact:true})).toBeVisible({timeout:10_000});
  await victim.getByRole('button',{name:'Remove team access'}).click();
  await expect(rescuer.getByRole('heading',{name:'Report owner GPS'})).toHaveCount(0,{timeout:10_000});
  await rescuer.getByRole('button',{name:'Stop sharing my location'}).click();
  await expect(rescuer.getByRole('button',{name:'Start sharing my location'})).toBeVisible();
  await expect(victim.locator('.rescue-location-row').filter({hasText:'Team GPS'}).getByText('Location unavailable',{exact:true})).toBeVisible({timeout:10_000});
  await victim.getByRole('button',{name:'Stop sharing',exact:true}).click();
  await expect(victim.getByRole('button',{name:'Share live for 15 minutes'})).toBeVisible();
  await context.setOffline(true);
  await expect(rescuer.locator('.rescue-map')).toHaveCount(0);
  await context.setOffline(false);
  expect(await page.evaluate(()=>(window as any).__gpsRequests)).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('private map loading is explicit and failed tiles have keyboard-accessible retry and follow controls',async({page})=>{
  let fail=true,requests=0;
  await page.route(tiles,async route=>{
    requests++;
    await route.fulfill(fail?{status:403,body:'Unavailable'}:{status:200,contentType:'image/png',body:pixel});
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/demo?view=rescue');
  const rescuer=page.getByRole('region',{name:'Responder demo'});
  await rescuer.getByRole('button',{name:/Synthetic rescue at the school/}).click();
  await expect(rescuer.getByText('OpenStreetMap receives the viewed map area when you load this map.')).toBeVisible();
  expect(requests).toBe(0);
  await rescuer.getByRole('button',{name:'Load private map'}).click();
  await expect(rescuer.getByText(/Map tiles could not load/)).toBeVisible();
  fail=false;
  const previous=requests;
  await rescuer.getByRole('button',{name:'Retry tiles'}).click();
  await expect.poll(()=>requests).toBeGreaterThan(previous);
  await expect(rescuer.getByText(/Map tiles could not load/)).toHaveCount(0);
  const follow=rescuer.getByRole('button',{name:'Follow locations'});
  await expect(follow).toHaveAttribute('aria-pressed','true');
  await follow.focus();await page.keyboard.press('Space');
  await expect(follow).toHaveAttribute('aria-pressed','false');
  await rescuer.getByRole('button',{name:'Recenter map'}).click();
  await rescuer.getByRole('button',{name:'Close map'}).click();
  await expect(rescuer.locator('.rescue-map')).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).__gpsRequests)).toBe(0);
});
