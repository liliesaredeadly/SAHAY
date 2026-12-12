import {parseArgs} from 'node:util';
import {randomBytes} from 'node:crypto';
import {readFile,writeFile,realpath} from 'node:fs/promises';
import {isAbsolute,relative,resolve,sep} from 'node:path';
import {createBackup,restoreBackup} from './backup-archive.mjs';

const usage='Usage: node scripts/backup.mjs key --key-file <new-file> | create|restore-files --input <directory> --output <new-directory> --key-file <file>';
let key;
try {
  const {values,positionals}=parseArgs({allowPositionals:true,options:{input:{type:'string'},output:{type:'string'},'key-file':{type:'string'}}});
  if(positionals.length!==1||!['key','create','restore-files'].includes(positionals[0])||!values['key-file'])throw Error(usage);
  const mode=positionals[0],keyPath=resolve(values['key-file']);
  if(mode==='key'){
    key=randomBytes(32);await writeFile(keyPath,key.toString('base64')+'\n',{flag:'wx',mode:0o600});
    console.log('Created a local encryption key. Store it separately from backup artifacts; no key value is displayed.');
  }else{
    if(!values.input||!values.output)throw Error(usage);
    const root=await realpath(resolve(values.input));
    const actualKey=await realpath(keyPath);
    for(const directory of [root,resolve(values.output)]){
      const part=relative(directory,actualKey);
      if(!isAbsolute(part)&&part!== '..'&&!part.startsWith('..'+sep))throw Error('Keep the key file outside both input and output directories.');
    }
    const encoded=(await readFile(keyPath,'utf8')).trim();
    if(!/^[A-Za-z0-9+/]{43}=$/.test(encoded))throw Error('Invalid local key file.');
    key=Buffer.from(encoded,'base64');
    const result=await (mode==='create'?createBackup:restoreBackup)(root,values.output,key);
    console.log(JSON.stringify({operation:mode,files:result.files,bytes:result.bytes,verified:true,scope:'Local files only; no remote database operation'}));
  }
}catch(error){
  // Filesystem/JSON errors can contain private filenames or manifest excerpts.
  const code=['ENOENT','EACCES','EPERM','EEXIST','ENOSPC'].includes(error?.code)?error.code:'VALIDATION_OR_INTEGRITY';
  console.error(`Local backup operation failed (${code}). Check command arguments, key, permissions and artifact integrity. Source files were not changed.`);
  process.exitCode=1;
}
finally{key?.fill(0);}
