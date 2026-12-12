import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {runProfile} from './lib/e2e-profile.mjs';
import {startWindowsOwnedJob,waitWindowsOwnedJob} from './lib/windows-owned-job.mjs';

// The public Windows entry always creates a Job; no environment flag bypasses it.
const raw=process.argv.slice(2),profiles=[],forward=[];
let output;
for(let index=0;index<raw.length;index++){
  const arg=raw[index];
  if(arg==='--project')profiles.push(raw[++index]);
  else if(arg.startsWith('--project='))profiles.push(arg.slice(10));
  else if(arg==='--output')output=raw[++index];
  else if(arg.startsWith('--output='))output=arg.slice(9);
  else forward.push(arg);
}
if(profiles.some(profile=>!['desktop','mobile'].includes(profile)))throw new Error('Select --project desktop or --project mobile');
if(!profiles.length)profiles.push('desktop','mobile');
let result=0;
for(const profile of new Set(profiles)){
  const artifacts=output?resolve(output):fileURLToPath(new URL('../test-results/',import.meta.url));
  const args=[...forward,'--project',profile,'--output',output&&new Set(profiles).size===1?artifacts:join(artifacts,profile)];
  let code;
  if(process.platform==='win32'){
    const batchMs=Number(process.env.SAHAY_E2E_TIMEOUT_MS??600_000);
    if(!Number.isSafeInteger(batchMs)||batchMs<1000||batchMs>3_600_000)throw new Error('Invalid SAHAY_E2E_TIMEOUT_MS');
    const budgetMs=batchMs+45_000;
    const job=startWindowsOwnedJob({executable:process.execPath,args:[fileURLToPath(new URL('./lib/e2e-profile.mjs',import.meta.url)),...args],
      cwd:fileURLToPath(new URL('../',import.meta.url)),budgetMs,env:{...process.env,SAHAY_E2E_JOB_CHILD:'1'}});
    let interrupted=false;
    const stop=()=>{interrupted=true;job.requestStop();};
    process.on('SIGINT',stop);process.on('SIGTERM',stop);
    try{const outcome=await waitWindowsOwnedJob(job,budgetMs);code=interrupted?130:outcome.controlError&&outcome.code===0?1:outcome.code;}
    catch(error){console.error(error.message);code=124;}
    finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);}
  }else code=await runProfile(args);
  if(code&&!result)result=code;
  if(code===130||code===124)break;
}
process.exitCode=result;
