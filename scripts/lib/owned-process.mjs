export const hasExited=child=>child.exitCode!==null||child.signalCode!==null;

export async function withDeadline(promise,timeoutMs,label){
  let timer;
  try{
    return await Promise.race([promise,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error(label)),Math.max(1,timeoutMs));
    })]);
  }finally{clearTimeout(timer);}
}

export function watchExit(child){
  if(hasExited(child))return Promise.resolve({code:child.exitCode,signal:child.signalCode});
  return new Promise(resolve=>{
    child.once('exit',(code,signal)=>resolve({code,signal}));
    child.once('error',()=>resolve({code:null,signal:null,error:true}));
  });
}

// Call only with ChildProcess objects launched by this runner. Never discover or
// select targets by executable name, port, user profile, or a supplied PID.
export async function forceKillOwnedTree(child,{processGroup=false,timeoutMs=10_000}={}){
  if(hasExited(child))return;
  if(!Number.isSafeInteger(child.pid)||child.pid<=0||child.pid===process.pid)throw new Error('Invalid owned process PID');
  const exit=watchExit(child);
  if(process.platform==='win32'){
    if(process.env.SAHAY_E2E_JOB_CHILD!=='1')throw new Error('Windows cleanup requires the owned Job guard');
    // libuv uses this ChildProcess's retained native process HANDLE on Windows.
    // The Job guard, not a rediscovered PID, owns and verifies all descendants.
    if(!child.kill('SIGKILL')&&!hasExited(child))throw new Error('Owned process termination failed');
  }else{
    try{process.kill(processGroup?-child.pid:child.pid,'SIGKILL');}
    catch(error){if(error.code!=='ESRCH')throw error;}
  }
  await withDeadline(exit,timeoutMs,'Owned process exit unconfirmed');
}

export async function stopOwnedProcess(child,{requestClose,processGroup=false,gracefulMs=5000}={}){
  if(!child)return {forced:false,exited:true};
  if(hasExited(child)){
    if(requestClose)await withDeadline(Promise.resolve().then(requestClose),gracefulMs,'Owned browser listener close deadline');
    return {forced:false,exited:true};
  }
  if(process.platform==='win32'){
    await forceKillOwnedTree(child);
    // After native process exit, close Playwright's local WebSocket listener.
    // Calling its close before exit can enter its synchronous taskkill fallback.
    if(requestClose)await withDeadline(Promise.resolve().then(requestClose),gracefulMs,'Owned browser listener close deadline');
    return {forced:true,exited:true,descendantDrain:'windows_job_guard'};
  }
  const exit=watchExit(child);
  try{
    await withDeadline(Promise.all([
      Promise.resolve().then(()=>requestClose?requestClose():child.kill('SIGTERM')),exit,
    ]),gracefulMs,'Owned process graceful close deadline');
    return {forced:false,exited:true};
  }catch{
    await forceKillOwnedTree(child,{processGroup});
    if(!hasExited(child))throw new Error('Owned process exit unconfirmed');
    return {forced:true,exited:true};
  }
}
