import {test,expect} from '@playwright/test';
import {createServer, type ServerResponse} from 'node:http';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {GET as offlineWorker} from '../../app/citizen/offline-worker/route';

const alice = '10000000-0000-4000-8000-000000000001';
const bob = '10000000-0000-4000-8000-000000000002';
const reports = new Map<string,{report_id:string;owner:string;text:string}>();
const media = new Map<string,{id:string;storage_path:string;object_present:boolean;uploaded:boolean}>();
let origin:string, server:ReturnType<typeof createServer>, bundle:string, reportCalls:number, registrations:number, uploads:number;
let loseReportReply:boolean, loseFinalizeReply:boolean, uploadedBytes:Buffer;
const json = (res:ServerResponse,status:number,value:unknown) => {
  res.writeHead(status,{'Content-Type':'application/json'});
  res.end(JSON.stringify(value));
};

test.beforeAll(async () => {
  const built = await build({
    entryPoints:['tests/e2e/fixtures/offline-app.tsx'], bundle:true, write:false,
    platform:'browser',jsx:'automatic',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'},
    plugins:[{name:'fixture-boundaries',setup(builder) {
      builder.onResolve({filter: /^(next\/(navigation|link)|.*\/lib\/supabase\/(browser|env)|\.\/workspace-provider)$/},
        () => ({path:resolve('tests/e2e/fixtures/offline-runtime.tsx')}));
    }}],
  });
  bundle = built.outputFiles[0].text;
  const worker = await offlineWorker().text();
  server = createServer(async (req,res) => {
    const path = req.url;
    if (path === '/citizen' || path === '/citizen/report') {
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});
      res.end('<!doctype html><html><meta name="viewport" content="width=device-width"><div id="root"></div><script src="/fixture.js"></script></html>');
    } else if (path === '/api/health') {
      json(res,200,{ok:true});
    } else if (path === '/fixture.js') {
      res.writeHead(200,{'Content-Type':'application/javascript'});res.end(bundle);
    } else if (path === '/citizen/offline-worker') {
      res.writeHead(200,{'Content-Type':'application/javascript','Service-Worker-Allowed':'/citizen'});res.end(worker);
    } else if (path?.startsWith('/api/') || path?.startsWith('/storage/')) {
      const body:Buffer[]=[];
      for await (const chunk of req) body.push(Buffer.from(chunk));
      const data:Record<string,string> = path.startsWith('/api/') ? JSON.parse(Buffer.concat(body).toString()) : {};
      const owner = req.headers.cookie?.match(/fixture_account=([^;]+)/)?.[1] ?? '';
      if (path.startsWith('/api/') && owner !== req.headers['x-submission-owner']) return json(res,403,{error:'Account changed'});
      if (path === '/api/reports') {
        reportCalls++;
        const key = owner+':'+data.idempotencyKey;
        if(reports.has(key)&&reports.get(key)!.text!==data.text)return json(res,409,{error:'This receipt key already belongs to a different source. Your unsent draft is preserved.'});
        if (!reports.has(key)) reports.set(key,{owner,text:data.text,report_id:crypto.randomUUID()});
        if (loseReportReply) {loseReportReply=false;return json(res,503,{error:'Receipt interrupted. Retry delivery.'});}
        return json(res,202,reports.get(key));
      }
      if (path === '/api/media') {
        registrations++;
        const key = data.reportId+':'+data.submissionKey;
        if (!media.has(key)) media.set(key,{id:crypto.randomUUID(),storage_path:owner+'/'+data.submissionKey,object_present:false,uploaded:false});
        return json(res,201,media.get(key));
      }
      if (path?.startsWith('/storage/')) {
        const metadata=Object.fromEntries(String(req.headers['upload-metadata']).split(',').map(item => {
          const [key,value]=item.trim().split(' ');return [key,Buffer.from(value,'base64').toString()];
        }));
        const asset=[...media.values()].find(row => row.storage_path === metadata.objectName);
        if (!asset || !Buffer.concat(body).length) return json(res,400,{error:'Missing upload'});
        uploads++;asset.object_present=true;uploadedBytes=Buffer.concat(body);
        res.writeHead(201,{Location:'/storage/upload/'+asset.id,'Tus-Resumable':'1.0.0','Upload-Offset':String(Buffer.concat(body).length)});return res.end();
      }
      if (path.endsWith('/finalize')) {
        const asset=[...media.values()].find(row => path.includes(row.id));
        if (!asset?.object_present) return json(res,400,{error:'Object missing'});
        asset.uploaded=true;
        if (loseFinalizeReply) {loseFinalizeReply=false;return json(res,503,{error:'Final receipt interrupted. Retry delivery.'});}
        return json(res,202,asset);
      }
      json(res,404,{});
    } else {res.writeHead(404);res.end();}
  });
  await new Promise<void>(ready => server.listen(0,'127.0.0.1',ready));
  const address=server.address();
  if (!address || typeof address === 'string') throw new Error('Missing fixture port');
  origin='http://127.0.0.1:'+address.port;
});
test.afterAll(async () => {if (server) await new Promise<void>(done => server.close(()=>done()));});
test.beforeEach(async ({context}) => {
  reports.clear();media.clear();reportCalls=0;registrations=0;uploads=0;loseReportReply=false;loseFinalizeReply=false;
  await context.addCookies([{url:origin,name:'fixture_account',value:alice}]);
});

test('a saved media report survives offline reload and retries across two tabs with one server receipt and upload',async ({page,context}) => {
  await page.goto(origin+'/citizen/report');
  await expect(page.getByText('Online',{exact:true})).toBeVisible();
  await page.waitForFunction(()=>navigator.serviceWorker.controller !== null);
  const second=await context.newPage();
  await second.goto(origin+'/citizen');
  await expect(second.getByText('Online',{exact:true})).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button',{name:'Image / video / voice'}).click();
  await page.getByRole('button',{name:'Images',exact:true}).click();
  await page.getByLabel('Choose source attachments').setInputFiles({name:'example.png',mimeType:'image/png',buffer:Buffer.from('synthetic pixels')});
  await page.getByLabel('Source caption').fill('School well flooded. Call 9876543210');
  await page.getByRole('button',{name:'Submit private report'}).click();
  await expect(second.getByText('Awaiting server receipt')).toBeVisible();
  await expect(page.getByLabel('Report delivery')).toContainText('[PHONE]');
  expect(reportCalls).toBe(0);
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'You’re offline'})).toBeVisible();
  await expect(page.getByText(/School well/)).toHaveCount(0);
  loseFinalizeReply=true;
  await context.setOffline(false);
  await expect(page.getByRole('heading',{name:'Report an incident'})).toBeVisible({timeout:15_000});
  // Reopening the signed-in workspace must also recover a committed but unacknowledged finalize.
  await expect.poll(()=>loseFinalizeReply).toBe(false);
  await page.reload();
  await expect.poll(()=>registrations).toBeGreaterThanOrEqual(2);
  await expect(page.getByLabel('Report delivery')).toContainText('No reports waiting to sync');
  expect([...reports.values()]).toEqual([{report_id:expect.any(String),owner:alice,text:'School well flooded. Call 9876543210'}]);
  expect(reportCalls).toBe(1);expect(uploads).toBe(1);expect(media.size).toBe(1);
  expect(uploadedBytes.toString()).toBe('synthetic pixels');
  const remaining = await page.evaluate(async () => {
    const db=await new Promise<IDBDatabase>((resolve,reject) => {
      const req=indexedDB.open('sahay-citizen-submissions');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    try {return await Promise.all(['reports','attachments'].map(table => new Promise<number>((resolve,reject) => {
      const req=db.transaction(table).objectStore(table).count();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    })));}
    finally {db.close();}
  });
  expect(remaining).toEqual([0,0]);
});

test('signed-out and switched accounts cannot see or send a pending report, and lost report receipts replay safely',async ({page,context}) => {
  await context.addInitScript(() => Object.defineProperty(navigator,'locks',{value:undefined}));
  await page.goto(origin+'/citizen');
  await expect(page.getByText('Online',{exact:true})).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('link',{name:'Write a report'}).click();
  await page.getByLabel('What is happening?').fill('Alice private draft');
  await page.getByRole('button',{name:'Submit private report'}).click();
  await expect(page.getByLabel('Report delivery')).toContainText('Alice private draft');
  await page.evaluate(() => {document.cookie='fixture_account=; path=/';window.dispatchEvent(new Event('fixture-auth'));});
  await expect(page.getByText('Sign in',{exact:true})).toBeVisible();
  await expect(page.getByText('Alice private draft')).toHaveCount(0);
  await context.addCookies([{url:origin,name:'fixture_account',value:bob}]);
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByLabel('Report delivery')).toContainText('No reports waiting to sync');
  expect(reportCalls).toBe(0);
  loseReportReply=true;
  await context.addCookies([{url:origin,name:'fixture_account',value:alice}]);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Receipt interrupted');
  await expect(page.getByLabel('Report delivery')).toContainText('Awaiting server receipt');
  await page.getByRole('button',{name:'Retry delivery'}).click();
  await expect(page.getByLabel('Report delivery')).toContainText('Server received report');
  await expect(page.getByLabel('Report delivery')).toContainText('No reports waiting to sync');
  expect(reportCalls).toBe(2);expect(reports.size).toBe(1);
  expect([...reports.values()][0].owner).toBe(alice);
});

test('storage exhaustion preserves the form and sends no report',async ({page,context}) => {
  await page.goto(origin+'/citizen/report');
  await expect(page.getByText('Online',{exact:true})).toBeVisible();
  const debuggerSession=await context.newCDPSession(page);
  await debuggerSession.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:1024});
  await page.getByRole('button',{name:'Image / video / voice'}).click();
  await page.getByRole('button',{name:'Images',exact:true}).click();
  await page.getByLabel('Choose source attachments').setInputFiles({name:'quota.png',mimeType:'image/png',buffer:Buffer.alloc(512*1024,7)});
  await page.getByLabel('Source caption').fill('Unsent source');
  await page.getByRole('button',{name:'Submit private report'}).click();
  await expect(page.getByRole('alert')).toContainText('Device storage is full');
  await expect(page.getByLabel('Source caption')).toHaveValue('Unsent source');
  await expect(page.getByRole('button',{name:'Remove attachment'})).toBeEnabled();
  await expect(page.getByLabel('Report delivery')).toContainText('No reports waiting to sync');
  expect(reportCalls).toBe(0);
});

test('a changed-source receipt conflict retains the exact draft and its attachment across reload',async({page,context})=>{
  await page.goto(origin+'/citizen/report');await expect(page.getByText('Online',{exact:true})).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button',{name:'Image / video / voice'}).click();await page.getByRole('button',{name:'Images',exact:true}).click();
  await page.getByLabel('Choose source attachments').setInputFiles({name:'contact_9876543210.png',mimeType:'image/png',buffer:Buffer.from('synthetic retained pixels')});
  const exact='  New distinct source. Call 9876543210\n\n  ';
  await page.getByLabel('Source caption').fill(exact);await page.getByRole('button',{name:'Submit private report'}).click();
  await expect(page.getByLabel('Report delivery')).toContainText('Awaiting server receipt');
  const saved=await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{const q=indexedDB.open('sahay-citizen-submissions');q.onsuccess=()=>resolve(q.result);});
    try{return await new Promise<{id:string;source:{text:string}}[]>(resolve=>{const q=db.transaction('reports').objectStore('reports').getAll();q.onsuccess=()=>resolve(q.result);});}finally{db.close();}
  });
  expect(saved[0].source.text).toBe(exact);
  reports.set(alice+':'+saved[0].id,{owner:alice,text:'First accepted source',report_id:crypto.randomUUID()});
  await context.setOffline(false);await expect(page.getByRole('alert')).toContainText('Your unsent draft is preserved');
  await page.reload();await expect(page.getByRole('alert')).toContainText('Your unsent draft is preserved');
  await page.getByText('Recover this preserved draft').click();
  await expect(page.getByLabel('Original saved source')).toHaveValue(exact);
  await page.getByRole('button',{name:'Prepare saved attachment copies'}).click();
  await expect(page.getByRole('link',{name:'Save contact_9876543210.png'})).toHaveAttribute('download','contact_9876543210.png');
  const retained=await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{const q=indexedDB.open('sahay-citizen-submissions');q.onsuccess=()=>resolve(q.result);});
    try{
      const rows=await Promise.all(['reports','attachments'].map(table=>new Promise<any[]>(resolve=>{const q=db.transaction(table).objectStore(table).getAll();q.onsuccess=()=>resolve(q.result);})))
      return [rows[0],await Promise.all(rows[1].map(async(file:File)=>({name:file.name,text:await file.text()})))];
    }finally{db.close();}
  });
  expect(retained[0][0].source.text).toBe(exact);expect(retained[1]).toEqual([{name:'contact_9876543210.png',text:'synthetic retained pixels'}]);
  expect([...reports.values()][0].text).toBe('First accepted source');expect(uploads).toBe(0);
  await expect(page.getByLabel('Report delivery')).toContainText('Awaiting server receipt');
});

test('cold offline text capture stays unclaimed across account changes until the author enters the recovery code',async ({page,context}) => {
  await page.goto(origin+'/citizen');
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByLabel('What is happening?').fill('Water rising at the market. Call 9876543210');
  await page.getByLabel('Incident site or landmark').fill('Market entrance near 9876543210');
  await page.getByRole('button',{name:'Save on this device'}).click();
  await expect(page.getByRole('status')).toHaveText('Saved on this device. Awaiting delivery.');
  const code = await page.locator('#code').innerText();
  expect(code).toMatch(/^([A-F\d]{4}-){3}[A-F\d]{4}$/);
  const saved = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const request=indexedDB.open('sahay-citizen-submissions'); request.onsuccess=()=>resolve(request.result);
    });
    try {return await new Promise<{source:{text:string;reportedLocation:string};owner:string}[]>(resolve=>{
      const request=db.transaction('reports').objectStore('reports').getAll(); request.onsuccess=()=>resolve(request.result);
    });} finally {db.close();}
  });
  expect(saved).toHaveLength(1);
  expect(saved[0].source).toEqual({text:'Water rising at the market. Call 9876543210',reportedLocation:'Market entrance near 9876543210'});
  expect(saved[0].owner).toMatch(/^offline-draft:/);
  expect(saved[0].owner).not.toContain(code);
  expect(reportCalls).toBe(0);
  await context.addCookies([{url:origin,name:'fixture_account',value:bob}]);
  await context.setOffline(false);
  await expect(page.getByRole('link',{name:'Open my dashboard'})).toBeVisible();
  await expect(page.locator('#code')).toHaveText(code);
  await page.getByRole('link',{name:'Open my dashboard'}).click();
  await expect(page.getByLabel('Report delivery')).toContainText('No reports waiting to sync');
  await expect(page.getByText(/Water rising at the market/)).toHaveCount(0);
  await page.getByText('Recover a report saved offline').click();
  await page.getByLabel('Recovery code').fill('0000-0000-0000-0000');
  await page.getByRole('button',{name:'Send with this account'}).click();
  await expect(page.getByRole('status').filter({hasText:'No unclaimed report'})).toBeVisible();
  expect(reportCalls).toBe(0);
  await context.addCookies([{url:origin,name:'fixture_account',value:alice}]);
  await page.reload();
  await expect(page.getByLabel('Report delivery')).toContainText('No reports waiting to sync');
  expect(reportCalls).toBe(0);
  await page.getByText('Recover a report saved offline').click();
  await page.getByLabel('Recovery code').fill(code);
  await page.getByRole('button',{name:'Send with this account'}).click();
  await expect(page.getByLabel('Report delivery')).toContainText('Server received report');
  expect([...reports.values()]).toEqual([{owner:alice,text:'Water rising at the market. Call 9876543210',report_id:expect.any(String)}]);
  await page.getByLabel('Recovery code').fill(code);
  await page.getByRole('button',{name:'Send with this account'}).click();
  await expect(page.getByRole('status').filter({hasText:'No unclaimed report'})).toBeVisible();
  expect(reportCalls).toBe(1);
});

test('reconnecting while composing on the cold offline page preserves unsaved text',async ({page,context})=>{
  await page.goto(origin+'/citizen/report');
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByLabel('What is happening?').fill('Still composing a private report');
  await context.setOffline(false);
  await expect(page.getByRole('link',{name:'Open my dashboard'})).toBeVisible();
  await expect(page.getByLabel('What is happening?')).toHaveValue('Still composing a private report');
  expect(reportCalls).toBe(0);
});
