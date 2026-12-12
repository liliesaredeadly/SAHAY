import {test,expect} from '@playwright/test';

const device={latitude:22.5736123,longitude:88.3612342,accuracy:8};
const pinText='22.573612, 88.361234';
const pinLink='https://www.google.com/maps/search/?api=1&query=22.5736123%2C88.3612342';
const mapTile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOaoJmQAAAAASUVORK5CYII=','base64');

test('real detection in the demo keeps device precision while district lookup receives rounded coordinates',async({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(device);
  await page.goto('/demo?view=citizen');
  await page.getByRole('button',{name:'Your area Select location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose your area'});
  const lookup=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/locations'&&r.method()==='POST');
  await picker.getByRole('button',{name:'Detect my location'}).click();
  await expect(picker.getByText(pinText,{exact:true})).toBeVisible();
  await expect(picker.getByText('Estimated accuracy ±8 m.')).toBeVisible();
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).toHaveAttribute('href',pinLink);
  expect((await lookup).postDataJSON()).toEqual({latitude:22.57,longitude:88.36});
  await picker.getByLabel('Street or landmark (optional)').fill('Exercise hall, north gate');
  await picker.getByRole('button',{name:'Save area'}).click();
  await expect(page.getByRole('heading',{name:'Kolkata, West Bengal'})).toBeVisible();
  await page.reload();
  await page.getByRole('button',{name:'Your area Exercise hall, north gate'}).click();
  await picker.getByRole('button',{name:/Saved area Exercise hall, north gate/}).click();
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).toHaveCount(0);
});

test('district lookup failure preserves the pin, manual district and optional remembered precision',async({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(device);
  await page.route('**/api/locations',r=>r.fulfill({status:503,json:{error:'Unavailable'}}));
  await page.goto('/demo?view=citizen');
  await page.getByRole('button',{name:'Your area Select location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose your area'});
  await picker.getByRole('button',{name:'Detect my location'}).click();
  await expect(picker.getByText(pinText,{exact:true})).toBeVisible();
  await picker.getByRole('combobox',{name:'State or union territory',exact:true}).selectOption('West Bengal');
  await picker.getByRole('combobox',{name:'District',exact:true}).selectOption('Kolkata');
  await picker.getByRole('checkbox',{name:'Remember this pin on this device'}).check();
  await picker.getByRole('button',{name:'Save area'}).click();
  await expect(picker).toHaveCount(0);
  await page.reload();
  await page.getByRole('button',{name:'Your area Kolkata'}).click();
  await picker.getByRole('button',{name:/Saved area Kolkata/}).click();
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).toHaveAttribute('href',pinLink);
  await picker.getByRole('button',{name:'Remove area and alerts'}).click();
  await page.reload();
  await expect(page.getByRole('button',{name:'Your area Select location'})).toBeVisible();
});

test('denied location offers manual selection without producing a device pin',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:(_:unknown,fail:(error:{code:number})=>void)=>fail({code:1})}});
  });
  await page.goto('/demo?view=citizen');
  await page.getByRole('button',{name:'Your area Select location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose your area'});
  await picker.getByRole('button',{name:'Detect my location'}).click();
  await expect(picker.getByRole('alert')).toContainText('Location access is off');
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).toHaveCount(0);
  await expect(picker.getByRole('button',{name:'Select on map'})).toBeVisible();
});

test('a slow high-accuracy request preserves a usable device estimate',async({page})=>{
  await page.clock.install();
  await page.addInitScript(coords=>{
    Object.defineProperty(navigator,'geolocation',{value:{
      getCurrentPosition(success:PositionCallback,_failure:PositionErrorCallback,options:PositionOptions) {
        if(!options.enableHighAccuracy)success({coords,timestamp:Date.now()} as GeolocationPosition);
      }
    }});
  },{...device,accuracy:320});
  await page.goto('/demo?view=citizen');
  await page.getByRole('button',{name:'Your area Select location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose your area'});
  await picker.getByRole('button',{name:'Detect my location'}).click();
  await page.clock.runFor(9_100);
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).toHaveAttribute('href',pinLink);
  await expect(picker.getByText(/Estimated accuracy ±320 m/)).toBeVisible();
});

test('an unresponsive location provider returns to address and map selection',async({page})=>{
  await page.clock.install();
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(){}}});
  });
  await page.goto('/demo?view=citizen');
  await page.getByRole('button',{name:'Your area Select location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose your area'});
  await picker.getByRole('button',{name:'Detect my location'}).click();
  await page.clock.runFor(9_100);
  await expect(picker.getByRole('alert')).toContainText('Location took too long');
  await expect(picker.getByRole('button',{name:'Detect my location'})).toBeEnabled();
  await expect(picker.getByRole('textbox',{name:'Search area or PIN code'})).toBeEnabled();
  await expect(picker.getByRole('button',{name:'Select on map'})).toBeEnabled();
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).toHaveCount(0);
});

test('a citizen can correct a low-accuracy device fix on the area map',async({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({...device,accuracy:900});
  await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({contentType:'image/png',body:mapTile}));
  await page.goto('/demo?view=citizen');
  await page.getByRole('button',{name:'Your area Select location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose your area'});
  await picker.getByRole('button',{name:'Detect my location'}).click();
  await expect(picker.getByText(/Estimated accuracy ±900 m/)).toBeVisible();
  await picker.getByRole('button',{name:'Adjust pin on map'}).click();
  const map=page.getByRole('region',{name:'Your location map'});
  await expect(map.locator('img.leaflet-tile-loaded').first()).toBeVisible();
  await map.click({position:{x:80,y:80}});
  await page.getByRole('button',{name:'Confirm pin'}).click();
  await expect(picker.getByText('Selected map pin',{exact:true})).toBeVisible();
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).not.toHaveAttribute('href',pinLink);
  await expect(picker.getByText(/Estimated accuracy/)).toHaveCount(0);
});

test('centering the area map on the device preserves the full fix and its accuracy',async({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(device);
  await page.route('https://tile.openstreetmap.org/**',r=>r.fulfill({contentType:'image/png',body:mapTile}));
  await page.goto('/demo?view=citizen');
  await page.getByRole('button',{name:'Your area Select location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose your area'});
  await picker.getByRole('button',{name:'Select on map'}).click();
  const map=page.getByRole('dialog',{name:'Select your location'});
  await map.getByRole('button',{name:'Center map on my phone'}).click();
  await expect(map.getByText('Selected pin · '+pinText,{exact:true})).toBeVisible();
  await expect(map.getByText('Estimated accuracy ±8 m.',{exact:true})).toBeVisible();
  await map.getByRole('button',{name:'Confirm pin'}).click();
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).toHaveAttribute('href',pinLink);
  await expect(picker.getByText('Estimated accuracy ±8 m.')).toBeVisible();

  await picker.getByLabel('Street or landmark (optional)').fill('Exercise hall, north gate');
  await picker.getByRole('checkbox',{name:'Remember this pin on this device'}).check();
  await picker.getByRole('button',{name:'Adjust pin on map'}).click();
  await map.getByRole('button',{name:'Confirm pin'}).click();
  await expect(picker.getByLabel('Street or landmark (optional)')).toHaveValue('Exercise hall, north gate');
  await expect(picker.getByRole('checkbox',{name:'Remember this pin on this device'})).toBeChecked();
  await expect(picker.getByText('Estimated accuracy ±8 m.')).toBeVisible();
});

test('detecting for a demo incident previews the actual device point separately from the exercise pin',async({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(device);
  await page.goto('/demo?view=citizen&mode=text');
  await page.getByRole('button',{name:'Choose incident location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose incident location'});
  await picker.getByRole('button',{name:'Detect my location'}).click();
  await expect(picker.getByRole('link',{name:'View pin in Google Maps'})).toHaveAttribute('href',pinLink);
  await expect(picker.getByRole('button',{name:'Use this location'})).toHaveCount(0);
  await expect(page.getByPlaceholder('Leave blank if unknown')).toHaveValue('');
});

test('a PIN-code result sets the warning district only after explicit confirmation',async({page})=>{
  await page.goto('/demo?view=citizen');
  const trigger=page.getByRole('button',{name:'Your area Select location'});
  await trigger.click();
  const picker=page.getByRole('dialog',{name:'Choose your area'});
  await expect(picker.getByRole('button',{name:'Detect my location'})).toBeVisible();
  await picker.getByRole('textbox',{name:'Search area or PIN code'}).fill('700001');
  await picker.getByRole('button',{name:/Radha Bazar.*Kolkata.*700001/}).click();
  await picker.getByRole('button',{name:'Save area'}).click();
  await expect(page.getByRole('button',{name:'Your area Radha Bazar · 700001'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'Your area Radha Bazar · 700001'})).toBeVisible();
  await page.getByRole('link',{name:'Write a report'}).click();
  await expect(page.getByPlaceholder('Leave blank if unknown')).toHaveValue('');
});

test('an incident can use a searched locality without recording an invented pin',async({page})=>{
  await page.goto('/demo?view=citizen&mode=text');
  const field=page.getByPlaceholder('Leave blank if unknown');
  await page.getByRole('button',{name:'Choose incident location'}).click();
  const picker=page.getByRole('dialog',{name:'Choose incident location'});
  await picker.getByRole('textbox',{name:'Search area or PIN code'}).fill('Radha Bazar');
  await picker.getByRole('button',{name:/Radha Bazar.*Kolkata.*700001/}).click();
  await expect(field).toHaveValue('');
  await picker.getByRole('button',{name:'Use this location'}).click();
  await expect(field).toHaveValue('Radha Bazar, Kolkata, West Bengal, 700001');
  await page.getByRole('button',{name:'Change incident location'}).click();
  await picker.getByRole('textbox',{name:'Search area or PIN code'}).fill('Footbridge exercise');
  await picker.getByRole('button',{name:'Use “Footbridge exercise” as a landmark'}).click();
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('Radha Bazar, Kolkata, West Bengal, 700001');
});
