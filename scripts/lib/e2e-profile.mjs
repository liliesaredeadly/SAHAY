import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from '@playwright/test';
import {hasExited,stopOwnedProcess,watchExit,withDeadline} from './owned-process.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
export async function runProfile(args){
const projects=args.flatMap((arg,index)=>arg==='--project'?[args[index+1]]:arg.startsWith('--project=')?[arg.slice(10)]:[]);
if(projects.length!==1||!['desktop','mobile'].includes(projects[0])){
  throw new Error('Select exactly one profile: node scripts/test-e2e.mjs --project desktop|mobile [Playwright options]');
}
const batchMs=Number(process.env.SAHAY_E2E_TIMEOUT_MS??600_000);
if(!Number.isSafeInteger(batchMs)||batchMs<1000||batchMs>3_600_000)throw new Error('Invalid SAHAY_E2E_TIMEOUT_MS');
const started=performance.now(),deadline=started+batchMs;
const report=(stage,extra={})=>console.log(JSON.stringify({kind:'owned_e2e',stage,project:projects[0],elapsedMs:Math.round(performance.now()-started),...extra}));
const remaining=()=>Math.max(1,deadline-performance.now());
let server,browserServer,worker,testExit=null,interruption=null,timedOut=false,cleanupFailed=false,exitCode=0,serverReady=false;
let wake;
const interrupted=new Promise(resolve=>{wake=resolve;});
const onInterrupt=signal=>{if(!interruption){interruption=signal;wake();report('interrupted',{signal});}};
const onSigint=()=>onInterrupt('SIGINT'),onSigterm=()=>onInterrupt('SIGTERM');
process.on('SIGINT',onSigint);process.on('SIGTERM',onSigterm);
const checkInterrupted=()=>{if(interruption)throw new Error('Owned E2E interrupted');};

async function freePort(){
  const socket=createServer();
  try{
    socket.listen(0,'127.0.0.1');
    await withDeadline(once(socket,'listening'),5000,'Local port allocation deadline');
    return socket.address().port;
  }finally{
    await withDeadline(new Promise(resolve=>socket.close(resolve)),5000,'Local port allocator close deadline');
  }
}

async function waitForHealth(origin,exit){
  const until=Math.min(deadline,performance.now()+60_000);
  while(performance.now()<until){
    checkInterrupted();
    if(hasExited(server))throw new Error('Owned Next server exited before readiness');
    try{if(!serverReady)throw new Error('Owned Next not ready');
      const response=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(1000),redirect:'error'});
      const ok=response.ok;await response.body?.cancel();
      if(ok)return;
    }catch{}
    const stopped=await Promise.race([exit.then(()=>true),wait(100).then(()=>false)]);
    if(stopped)throw new Error('Owned Next server exited before readiness');
  }
  throw new Error('Owned Next server readiness deadline');
}

try{
  const origin='http://127.0.0.1:'+await freePort();checkInterrupted();
  server=spawn(process.execPath,[fileURLToPath(new URL('../../node_modules/next/dist/bin/next',import.meta.url)),'start','--hostname','127.0.0.1','--port',new URL(origin).port],{
    cwd:root,shell:false,windowsHide:true,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe'],
    env:{...process.env,NEXT_TELEMETRY_DISABLED:'1',APP_ORIGIN:origin,NEXT_PUBLIC_SITE_URL:origin},
  });
  let startup='';
  server.stdout.on('data',part=>{startup=(startup+part.toString()).slice(-4096);if(startup.includes('Ready in'))serverReady=true;process.stdout.write(part);});
  server.stderr.on('data',part=>process.stderr.write(part));
  const serverExit=watchExit(server);
  serverExit.then(outcome=>report('server_exited',{serverPid:server.pid,...outcome}));
  report('server_started',{serverPid:server.pid,origin});
  await waitForHealth(origin,serverExit);checkInterrupted();
  if(!serverReady||hasExited(server))throw new Error('Owned Next readiness unconfirmed');
  browserServer=await chromium.launchServer({channel:process.env.CI?undefined:'chrome',headless:true,host:'127.0.0.1',port:0,timeout:Math.min(20_000,remaining())});
  checkInterrupted();
  const endpoint=new URL(browserServer.wsEndpoint());
  if(endpoint.protocol!=='ws:'||endpoint.hostname!=='127.0.0.1')throw new Error('Unexpected owned browser endpoint');
  report('browser_started',{browserPid:browserServer.process().pid});
  const config=args.some(arg=>arg==='--config'||arg.startsWith('--config='))?[]:['--config',fileURLToPath(new URL('../../playwright.config.ts',import.meta.url))];
  worker=spawn(process.execPath,[fileURLToPath(new URL('../../node_modules/@playwright/test/cli.js',import.meta.url)),'test',...config,...args,'--workers','1'],{
    cwd:root,shell:false,windowsHide:true,detached:process.platform!=='win32',stdio:['ignore','inherit','inherit'],
    env:{...process.env,SAHAY_E2E_OWNED:'1',SAHAY_E2E_ORIGIN:origin,SAHAY_E2E_WS_ENDPOINT:endpoint.href,
      PW_TEST_CONNECT_WS_ENDPOINT:endpoint.href,PW_TEST_CONNECT_HEADERS:'',PW_TEST_CONNECT_EXPOSE_NETWORK:''},
  });
  const workerExit=watchExit(worker);report('playwright_started',{runnerPid:worker.pid});
  const outcome=await withDeadline(Promise.race([
    workerExit,serverExit.then(()=>{throw new Error('Owned Next server exited during Playwright');}),
    interrupted.then(()=>{throw new Error('Owned E2E interrupted');}),
  ]),remaining(),'Owned E2E batch deadline');
  if(outcome.error)throw new Error('Playwright could not start');
  if(hasExited(server))throw new Error('Owned Next server exited during Playwright');
  testExit=outcome.code??1;
  report('playwright_exited',{testExit,signal:outcome.signal});
}catch(error){
  timedOut=error.message==='Owned E2E batch deadline'||performance.now()>=deadline;
  report('run_failed',{reason:error.message,timedOut});
  exitCode=interruption?130:timedOut?124:1;
}finally{
  for(const [name,child,options] of [
    ['playwright',worker,{processGroup:process.platform!=='win32'}],
    ['browser',browserServer?.process(),{requestClose:()=>browserServer.close()}],
    ['server',server,{processGroup:process.platform!=='win32'}],
  ]){
    try{const result=await stopOwnedProcess(child,options);report('process_closed',{name,pid:child?.pid??null,...result});}
    catch(error){cleanupFailed=true;report('cleanup_failed',{name,pid:child?.pid??null,reason:error.message});}
  }
  process.off('SIGINT',onSigint);process.off('SIGTERM',onSigterm);
  if(testExit!==null)exitCode=testExit===0&&interruption?130:testExit;
  if(cleanupFailed&&!exitCode)exitCode=1;
  report('complete',{testExit,exitCode,timedOut,cleanupFailed,
    runnerExited:!worker||hasExited(worker),browserExited:!browserServer||hasExited(browserServer.process()),serverExited:!server||hasExited(server)});
}
return exitCode;
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  process.exitCode=await runProfile(process.argv.slice(2));
}
