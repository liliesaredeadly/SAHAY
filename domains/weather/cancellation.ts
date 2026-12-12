// A caller can stop waiting even when a fetch/stream adapter ignores its signal.
// Observing both promises also handles a later upstream rejection safely.
export function withWeatherAbort<T>(work:Promise<T>,signal?:AbortSignal):Promise<T>{
  if(!signal)return work;
  let abort=()=>{};
  const cancelled=new Promise<never>((_resolve,reject)=>{
    abort=()=>reject(signal.reason??new DOMException('Weather request cancelled','AbortError'));
    if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});
  });
  return Promise.race([work,cancelled]).finally(()=>signal.removeEventListener('abort',abort));
}
