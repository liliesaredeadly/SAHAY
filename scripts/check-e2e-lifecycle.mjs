import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {withDeadline} from './lib/owned-process.mjs';
import {startWindowsOwnedJob,waitWindowsOwnedJob} from './lib/windows-owned-job.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const tree=fileURLToPath(new URL('../tests/fixtures/owned-process-tree.mjs',import.meta.url));
const records=output=>output.split(/\r?\n/).flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
const report=(name,extra={})=>console.log(JSON.stringify({kind:'owned_e2e_proof',name,verified:true,...extra}));
async function until(predicate,label,timeout=15_000){
  const end=performance.now()+timeout;
  while(performance.now()<end){if(predicate())return;await wait(25);}
  throw new Error(label);
}
const alive=pid=>{try{process.kill(pid,0);return true;}catch(error){if(error.code==='ESRCH')return false;throw error;}};

async function nativeProofs(){
  const start=(mode,extra={})=>startWindowsOwnedJob({executable:process.execPath,args:[tree,mode],cwd:root,budgetMs:10_000,...extra});
  const complete=async(job,expected,name,check=()=>{})=>{
    const outcome=await waitWindowsOwnedJob(job,10_000);assert.equal(outcome.code,expected,name+' original exit');
    const events=records(job.output()),last=events.findLast(event=>event.kind==='owned_windows_job'&&(event.stage==='complete'||event.stage==='launch_or_run_failure_cleaned'));
    assert.ok(last,name+' native completion');assert.equal(last.active,0,name+' native job drain');
    check(events);report(name,{exitCode:outcome.code,active:last.active,forced:last.forced});return events;
  };
  const quote=['a space','a"quote','trailing\\','slash\\"quote','$(not-a-shell); & | < >'];
  let job=start('quote',{args:[tree,'quote',...quote]});
  let events=await complete(job,0,'native_argument_quoting',events=>assert.deepEqual(events.find(event=>event.kind==='owned_tree_quote')?.args,quote));
  job=start('quote',{failAssignment:true});
  await complete(job,1,'native_contained_pre_resume_failure');
  job=start('parent');events=await complete(job,17,'native_parent_exits_before_grandchild',events=>assert.ok(events.some(event=>event.stage==='leftover_detected'&&event.active>=2),'The old parent-only cleanup gap must be observed before native reap'));
  job=start('wait',{budgetMs:1500});await complete(job,124,'native_deadline');
  job=start('wait');
  await until(()=>records(job.output()).some(event=>event.kind==='owned_tree_child'),'Interrupted fixture did not create its grandchild');
  job.requestStop();job.requestStop();await complete(job,130,'native_interruption');job.requestStop();
  job=start('wait');
  await until(()=>records(job.output()).some(event=>event.kind==='owned_tree_child'),'Forced guard fixture did not create its grandchild');
  const owned=records(job.output()).flatMap(event=>event.kind==='owned_tree_parent'||event.kind==='owned_tree_child'?[event.pid,event.child]:[]);
  assert.ok(owned.length>=4);job.child.kill('SIGKILL');
  const killed=await withDeadline(job.complete,10_000,'Forced guard exit deadline');assert.notEqual(killed.code,0);
  job.child.stdin.destroy();
  await until(()=>owned.every(pid=>!alive(pid)),'Owned descendants survived guard handle close',10_000);
  report('native_guard_handle_close',{exitCode:killed.code,ownedPidsChecked:new Set(owned).size,remaining:0});
}

async function workerProofs(){
  for(const [name,expected,budgetMs] of [['success',0,60_000],['assertion',1,60_000],['timeout',124,25_000]]){
    const child=spawn(process.execPath,['scripts/test-e2e.mjs','--project','desktop','--config','tests/fixtures/playwright-lifecycle.config.ts','--output','.data/playwright-lifecycle-'+name],{
      cwd:root,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe'],
      env:{...process.env,SAHAY_E2E_LIFECYCLE_CASE:name,SAHAY_E2E_TIMEOUT_MS:String(budgetMs)},
    });
    let output='';
    const forward=part=>{output=(output+part.toString()).slice(-2_000_000);process.stdout.write(part);};
    child.stdout.on('data',forward);child.stderr.on('data',forward);
    const completion=new Promise(resolve=>{child.once('error',()=>resolve(1));child.once('close',code=>resolve(code));});
    let code;
    try{code=await withDeadline(completion,budgetMs+90_000,'Actual worker proof deadline');}
    finally{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await withDeadline(completion,15_000,'Actual worker proof cleanup deadline');}}
    assert.equal(code,expected,'Actual worker '+name+' exit');
    assert.ok(output.includes('"kind":"lifecycle_worker"'),'An actual Playwright worker must reach the synthetic page');
    if(name==='assertion')assert.ok(output.includes('Synthetic owned-runner assertion'),'Keep the original assertion');
    const last=records(output).findLast(event=>event.kind==='owned_windows_job'&&event.stage==='complete');
    if(process.platform==='win32'){assert.ok(last,'Actual worker native completion');assert.equal(last.active,0);}
    report('actual_worker_'+name,{exitCode:code,nativeActive:last?.active??null});
  }
}

const selected=process.argv[2]??'all';
if(!['all','--native','--workers'].includes(selected))throw new Error('Use --native or --workers');
if(selected!=='--workers'&&process.platform==='win32')await nativeProofs();
if(selected!=='--native')await workerProofs();
