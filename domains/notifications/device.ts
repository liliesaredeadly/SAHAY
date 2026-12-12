const contextCache='sahay-push-context-v1';
let pending:Promise<void>=Promise.resolve();
function update(operation:()=>Promise<void>):Promise<void> {
  const next=pending.then(async()=>{
    if(navigator.locks?.request)await navigator.locks.request('sahay-push-context-write',operation);
    else await operation();
  });
  pending=next.catch(()=>{});
  return next;
}
export function bindNotificationOwner(owner:string|null,expectedOwner?:string) {
  return update(async()=>{
    if(!('caches' in window))return;
    const cache=await caches.open(contextCache);
    if(owner)await cache.put('/citizen/push-owner',new Response(owner));
    else {
      if(expectedOwner && await (await cache.match('/citizen/push-owner'))?.text()!==expectedOwner)return;
      await cache.delete('/citizen/push-owner');
      await cache.delete('/citizen/push-area');
      const reg=await navigator.serviceWorker?.getRegistration('/citizen');
      for(const item of await reg?.getNotifications()??[]) item.close();
    }
  });
}
export function bindNotificationArea(owner:string,area:{state:string;district:string}|null) {
  return update(async()=>{
    if(!('caches' in window))return;
    const cache=await caches.open(contextCache);
    if(area)await cache.put('/citizen/push-area',new Response(JSON.stringify([owner,area.state,area.district])));
    else await cache.delete('/citizen/push-area');
  });
}
