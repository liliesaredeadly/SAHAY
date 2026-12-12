import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {dirname,delimiter,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {hasExited,withDeadline} from './owned-process.mjs';

function powershellPath(){
  const candidates=[
    ...(process.env.PATH??'').split(delimiter).map(path=>join(path,'pwsh.exe')),
    ...(process.env.PSModulePath??'').split(delimiter).map(path=>join(dirname(path),'pwsh.exe')),
  ];
  const executable=candidates.find(path=>existsSync(path));
  if(!executable)throw new Error('Owned Windows E2E requires PowerShell7 (pwsh.exe)');
  return executable;
}

export function startWindowsOwnedJob({executable,args,cwd,budgetMs,failAssignment=false,env=process.env,forward=true}){
  if(process.platform!=='win32')throw new Error('Windows Job guard requires Windows');
  if(!Number.isSafeInteger(budgetMs)||budgetMs<100||budgetMs>3_900_000)throw new Error('Invalid owned Job deadline');
  const payload=Buffer.from(JSON.stringify({executable,args,cwd,budgetMs,failAssignment}),'utf8').toString('base64');
  const child=spawn(powershellPath(),['-NoLogo','-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./windows-owned-job.ps1',import.meta.url)),'-Payload',payload],{
    cwd,shell:false,windowsHide:true,env,stdio:['pipe','pipe','pipe'],
  });
  let output='',stopRequested=false,controlError=false;
  const expectedPipeError=error=>['EPIPE','ERR_STREAM_DESTROYED','ERR_STREAM_WRITE_AFTER_END'].includes(error.code);
  child.stdin.on('error',error=>{if(!expectedPipeError(error))controlError=true;});
  child.stdout.on('data',part=>{output=(output+part.toString()).slice(-2_000_000);if(forward)process.stdout.write(part);});
  child.stderr.on('data',part=>{output=(output+part.toString()).slice(-2_000_000);if(forward)process.stderr.write(part);});
  const complete=new Promise(resolve=>{
    child.once('error',()=>resolve({code:1,error:true}));
    child.once('close',(code,signal)=>resolve({code:code??1,signal,controlError}));
  });
  return {child,complete,output:()=>output,requestStop:()=>{
    if(stopRequested||hasExited(child)||child.stdin.destroyed||child.stdin.writableEnded)return;
    stopRequested=true;
    try{child.stdin.end('stop\n');}catch(error){if(!expectedPipeError(error))controlError=true;}
  }};
}

export async function waitWindowsOwnedJob(job,budgetMs){
  try{return await withDeadline(job.complete,budgetMs+30_000,'Owned Job guard deadline');}
  catch(error){
    // Killing this owned guard handle closes its non-inherited Job handle.
    // KILL_ON_JOB_CLOSE then terminates only that Job, including orphan children.
    if(!hasExited(job.child))job.child.kill('SIGKILL');
    await withDeadline(job.complete,10_000,'Owned Job guard exit unconfirmed');
    throw error;
  }finally{job.child.stdin.destroy();}
}
