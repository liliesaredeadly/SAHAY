import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {chromium} from '@playwright/test';

const socket=createServer().listen(0,'127.0.0.1');
await once(socket,'listening');
const port=socket.address().port;
await new Promise(resolve=>socket.close(resolve));
const child=spawn(process.execPath,['--import','tsx','scripts/relay.ts','--local-demo'],{
  env:{...process.env,SAHAY_RELAY_PORT:String(port)},stdio:['pipe','pipe','pipe'],
});
let browser,output='';
try {
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Station startup timed out.')),30_000);
    timer.unref();
    child.stdout.on('data',part=>{
      output+=part;
      if (output.includes('Forwarding is offline')) {clearTimeout(timer);resolve();}
    });
    child.once('exit',()=>reject(Error('Station stopped before serving the form.')));
  });
  const code=output.match(/Station access code: ([a-f0-9]+)/)[1];
  browser=await chromium.launch({channel:process.env.CI?undefined:'chrome',headless:true});
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+port);
  const form=page.locator('form').filter({has:page.getByRole('button',{name:'Save new report at hotspot'})});
  await form.getByLabel('What is happening?').fill('Synthetic exercise: school well flooded');
  await form.getByLabel('Station access code').fill(code);
  const submitted=page.waitForResponse(r=>new URL(r.url()).pathname==='/submit');
  await form.getByRole('button').click();
  const response=await submitted;
  if (response.status()!==201) throw Error('Station form returned '+response.status()+' '+await response.text());
  await page.getByRole('heading',{name:'Received by hotspot'}).waitFor();
  await page.getByRole('button',{name:'Check delivery status'}).click();
  await page.getByText(/Awaiting a control-room receipt/).waitFor();
  console.log('Browser confirmed durable station receipt while offline.');
  child.stdin.write('online\n');
  for(let i=0;i<30;i++){
    await page.waitForTimeout(1000);
    await page.getByRole('button',{name:'Check delivery status'}).click();
    if(await page.getByRole('heading',{name:'Received by control room'}).count()) break;
  }
  await page.getByRole('heading',{name:'Received by control room'}).waitFor({timeout:1000});
  console.log('Browser confirmed separate control-room receipt after simulated reconnection.');
} finally {
  await browser?.close();
  if(child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}
}
