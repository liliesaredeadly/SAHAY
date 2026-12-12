import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const mode=process.argv[2];
if(mode==='quote'){
  console.log(JSON.stringify({kind:'owned_tree_quote',args:process.argv.slice(3)}));
}else{
  const self=fileURLToPath(import.meta.url);
  if(mode==='parent'||mode==='wait'){
    const child=spawn(process.execPath,[self,'child'],{stdio:['ignore','inherit','inherit','ipc'],windowsHide:true,detached:true});
    child.once('spawn',()=>console.log(JSON.stringify({kind:'owned_tree_parent',pid:process.pid,child:child.pid})));
    if(mode==='parent')child.once('message',()=>{process.exitCode=17;child.disconnect();child.unref();});
    else setInterval(()=>{},1000);
  }else if(mode==='child'){
    const child=spawn(process.execPath,[self,'grandchild'],{stdio:'inherit',windowsHide:true,detached:true});
    child.once('spawn',()=>{console.log(JSON.stringify({kind:'owned_tree_child',pid:process.pid,child:child.pid}));process.send?.('ready');});
    setInterval(()=>{},1000);
  }else if(mode==='grandchild')setInterval(()=>{},1000);
  else throw new Error('Unknown owned process fixture');
}
