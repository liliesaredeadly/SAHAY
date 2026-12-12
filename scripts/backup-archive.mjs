import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {access,appendFile,lstat,mkdir,open,readFile,readdir,realpath,rename,rm,stat,writeFile} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const magic=Buffer.from('SAHAYBK1');
const maxFiles=100_000,maxManifest=32*1024*1024;
function within(parent,path){const part=relative(parent,path);return part===''||(!isAbsolute(part)&&part!=='..'&&!part.startsWith('..'+sep));}
function safeName(name){return typeof name==='string'&&name.length<4096&&!/[\\:<>"|?*\x00-\x1f]/.test(name)&&!name.startsWith('/')&&name.split('/').length<=32&&name.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[. ]$/.test(p)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p));}
/** Apply one portable namespace rule at creation and restore, including directories. */
export function assertPortableNames(names){
  const prefixes=new Map();
  for(const name of names){
    if(!safeName(name))throw Error('Unsupported backup filename.');
    const parts=name.split('/');
    for(let i=0;i<parts.length;i++){
      const prefix=parts.slice(0,i+1).join('/'),key=prefix.normalize('NFC').toUpperCase(),file=i===parts.length-1;
      const old=prefixes.get(key);
      if(old&&(old.name!==prefix||old.file||file))throw Error('Duplicate or conflicting portable backup filename.');
      prefixes.set(key,{name:prefix,file});
    }
  }
}
async function missing(path){try{await access(path);throw Error('Destination already exists.');}catch(error){if(error.code!=='ENOENT')throw error;}}
function validKey(key){if(!Buffer.isBuffer(key)||key.length!==32)throw Error('A 32-byte backup key is required.');}
async function canonicalDestination(output){const requested=resolve(output);await mkdir(dirname(requested),{recursive:true});return join(await realpath(dirname(requested)),basename(requested));}
async function stageFor(output){await missing(output);const stage=join(dirname(output),'.sahay-backup-'+randomUUID());await mkdir(stage,{mode:0o700});return {output,stage};}
async function discard(stage,output){
  let info;try{info=await lstat(stage);}catch(error){if(error.code==='ENOENT')return;throw error;}
  const parent=await realpath(dirname(output)),actual=await realpath(stage);
  if(info.isSymbolicLink()||!info.isDirectory()||!within(parent,actual)||!basename(actual).startsWith('.sahay-backup-'))throw Error('Unexpected staging directory');
  await rm(actual,{recursive:true,force:true});
}
async function walk(root,folder=root,files=[]){
  for(const entry of await readdir(folder,{withFileTypes:true})){
    const path=join(folder,entry.name),info=await lstat(path);
    if(info.isSymbolicLink())throw Error('Backup inputs must not contain symbolic links or junctions.');
    const actual=await realpath(path);if(!within(root,actual))throw Error('Backup input escapes its source directory.');
    if(info.isDirectory())await walk(root,path,files);
    else if(info.isFile()){const name=relative(root,path).split(sep).join('/');if(!safeName(name))throw Error('Unsupported backup filename.');files.push({name,path});}
    else throw Error('Backup inputs must contain regular files only.');
    if(files.length>maxFiles)throw Error('Backup contains too many files.');
  }
  return files;
}
async function encryptFile(input,output,key){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),hash=createHash('sha256');
  const before=await stat(input);let bytes=0;
  const stream=createReadStream(input);
  await writeFile(output,Buffer.concat([magic,iv]),{flag:'wx',mode:0o600});
  await pipeline(stream,new Transform({transform(chunk,_encoding,done){bytes+=chunk.length;hash.update(chunk);done(null,chunk);}}),cipher,createWriteStream(output,{flags:'a'}));
  await appendFile(output,cipher.getAuthTag());
  const after=await stat(input);
  if(before.size!==bytes||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ino!==before.ino)throw Error('Backup input changed during capture.');
  return {bytes,sha256:hash.digest('hex')};
}
function encryptBuffer(data,key){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([magic,iv,cipher.update(data),cipher.final(),cipher.getAuthTag()]);}
function decryptBuffer(bytes,key){if(bytes.length<36||!bytes.subarray(0,8).equals(magic))throw Error('Invalid backup header.');const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(8,20));decipher.setAuthTag(bytes.subarray(-16));return Buffer.concat([decipher.update(bytes.subarray(20,-16)),decipher.final()]);}

/** Local files only. The caller must first produce consistent DB and object exports. */
export async function createBackup(input,output,key){
  validKey(key);const root=await realpath(resolve(input));output=await canonicalDestination(output);
  if(within(root,output))throw Error('Backup destination must not be inside its source.');
  const files=await walk(root);if(!files.length)throw Error('Backup source is empty.');
  assertPortableNames(files.map(file=>file.name));
  const {stage}=await stageFor(output);
  try {
    const manifest={version:1,createdAt:new Date().toISOString(),files:[]};
    for(const file of files.sort((a,b)=>a.name.localeCompare(b.name))){
      const object=createHash('sha256').update(file.name).digest('hex')+'.enc';
      manifest.files.push({name:file.name,object,...await encryptFile(file.path,join(stage,object),key)});
    }
    const encoded=Buffer.from(JSON.stringify(manifest));if(encoded.length>maxManifest)throw Error('Backup manifest is too large.');
    await writeFile(join(stage,'manifest.enc'),encryptBuffer(encoded,key),{flag:'wx',mode:0o600});
    await writeFile(join(stage,'README.txt'),'SAHAY encrypted local backup v1. Requires its separate32-byte key. Verify and restore only with reviewed backup tooling.\n',{flag:'wx',mode:0o600});
    await missing(output);await rename(stage,output);
    return {files:manifest.files.length,bytes:manifest.files.reduce((sum,f)=>sum+f.bytes,0)};
  }catch(error){await discard(stage,output);throw error;}
}

export async function restoreBackup(input,output,key){
  validKey(key);const root=await realpath(resolve(input));output=await canonicalDestination(output);
  if(within(root,output))throw Error('Restore destination must not be inside the archive.');
  await missing(output);
  const manifestPath=join(root,'manifest.enc'),manifestInfo=await lstat(manifestPath);
  if(!manifestInfo.isFile()||manifestInfo.isSymbolicLink()||manifestInfo.size>maxManifest+36)throw Error('Invalid backup manifest.');
  const manifest=JSON.parse(decryptBuffer(await readFile(manifestPath),key).toString('utf8'));
  if(manifest.version!==1||!Array.isArray(manifest.files)||!manifest.files.length||manifest.files.length>maxFiles)throw Error('Invalid backup manifest.');
  assertPortableNames(manifest.files.map(file=>file.name));
  for(const f of manifest.files){
    if(!/^[a-f0-9]{64}\.enc$/.test(f.object)||!Number.isSafeInteger(f.bytes)||f.bytes<0||!/^[a-f0-9]{64}$/.test(f.sha256))throw Error('Invalid backup file entry.');
  }
  const {stage}=await stageFor(output);
  try {
    for(const file of manifest.files){
      const source=join(root,file.object),info=await lstat(source);
      if(!info.isFile()||info.isSymbolicLink()||info.size!==file.bytes+36)throw Error('Backup object size mismatch.');
      const handle=await open(source,'r');let header=Buffer.alloc(20),tag=Buffer.alloc(16);
      try{await handle.read(header,0,20,0);await handle.read(tag,0,16,info.size-16);}finally{await handle.close();}
      if(!header.subarray(0,8).equals(magic))throw Error('Invalid backup object.');
      const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(8));decipher.setAuthTag(tag);
      const target=join(stage,...file.name.split('/'));if(!within(stage,target))throw Error('Unsafe restore path.');
      await mkdir(dirname(target),{recursive:true,mode:0o700});
      const hash=createHash('sha256');let bytes=0;
      const encrypted=file.bytes?createReadStream(source,{start:20,end:info.size-17}):Readable.from([]);
      await pipeline(encrypted,decipher,new Transform({transform(chunk,_encoding,done){bytes+=chunk.length;hash.update(chunk);done(null,chunk);}}),createWriteStream(target,{flags:'wx',mode:0o600}));
      if(bytes!==file.bytes||hash.digest('hex')!==file.sha256)throw Error('Restored content checksum mismatch.');
    }
    await missing(output);await rename(stage,output);
    return {files:manifest.files.length,bytes:manifest.files.reduce((sum,f)=>sum+f.bytes,0)};
  }catch(error){await discard(stage,output);throw error;}
}
