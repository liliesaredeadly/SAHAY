import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, watch } from 'node:fs';
import { resolve } from 'node:path';
const env={...process.env};
const cert=resolve('.data/certs/windows-roots.pem');
if(existsSync(cert)&&!env.NODE_EXTRA_CA_CERTS)env.NODE_EXTRA_CA_CERTS=cert;
const children=new Set<ChildProcess>();let closing=false,api:ChildProcess,restarting=false;
function launch(args:string[]){const child=spawn(process.execPath,args,{stdio:'inherit',env,windowsHide:true});children.add(child);child.on('exit',code=>{children.delete(child);if(code&&!closing&&!restarting){console.error('A development service exited with code '+code);shutdown();}});return child;}
function startApi(){api=launch(['--import','tsx','apps/api/src/main.ts']);}
function shutdown(){if(closing)return;closing=true;children.forEach(child=>child.kill());setTimeout(()=>process.exit(),500).unref();}
startApi();launch(['node_modules/vite/bin/vite.js','--config','apps/web/vite.config.ts','--host','127.0.0.1','--port','5173']);
let debounce:ReturnType<typeof setTimeout>;
if(existsSync('.env'))watch('.env',()=>{clearTimeout(debounce);debounce=setTimeout(()=>{if(closing||restarting)return;restarting=true;api.once('exit',()=>{restarting=false;startApi();});api.kill();},500);});
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
