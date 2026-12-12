import {createHash} from 'node:crypto';
import {lstat,readFile,readdir,realpath,writeFile} from 'node:fs/promises';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {z} from 'zod';
import {assertPortableNames} from './backup-archive.mjs';

const scope='synthetic-native-postgres-fixture';
const file=z.object({bytes:z.number().int().min(0).max(64*1024*1024),sha256:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
const object=file.extend({bucket:z.enum(['incident-media-raw','incident-media-processed']),path:z.string().min(1).max(1000)}).strict();
const manifestSchema=z.object({version:z.literal(1),scope:z.literal(scope),database:file,roles:file,objects:z.array(object).max(1000)}).strict();
const within=(root,path)=>{const part=relative(root,path);return part===''||!isAbsolute(part)&&part!=='..'&&!part.startsWith('..'+sep);};
const objectFile=item=>'objects/'+item.bucket+'/'+item.path;
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

/** No caller-provided production/project endpoint is accepted by this synthetic-only drill. */
export function validateRecoveryEndpoints(source,target,{optIn=false,ci=false}={}){
  if(!optIn)throw Error('Explicit synthetic restore opt-in is required.');
  let first,second;
  try{first=new URL(source);second=new URL(target);}catch{throw Error('Two disposable fixture URLs are required.');}
  for(const [index,url] of [first,second].entries()){
    const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    const service=ci&&url.hostname===(index===0?'sahay-recovery-source':'sahay-recovery-target');
    if(!['postgres:','postgresql:'].includes(url.protocol)||(!loopback&&!service)||url.username!=='postgres'||url.search||url.hash||
      url.pathname!==(index===0?'/sahay_recovery_source_test':'/sahay_recovery_restore_test'))throw Error('Restore requires the allowlisted disposable PostgreSQL fixtures.');
  }
  if(first.hostname===second.hostname&&(first.port||'5432')===(second.port||'5432'))throw Error('Source and restore fixtures require separate servers.');
  return {source:first,target:second};
}

async function inventory(root,folder=root,files=[]){
  for(const entry of await readdir(folder,{withFileTypes:true})){
    const path=join(folder,entry.name),info=await lstat(path);
    if(info.isSymbolicLink()||!within(root,await realpath(path)))throw Error('Unsafe recovery inventory.');
    if(info.isDirectory())await inventory(root,path,files);
    else if(info.isFile()){if(info.size>64*1024*1024)throw Error('Synthetic recovery file size limit.');files.push(relative(root,path).split(sep).join('/'));}
    else throw Error('Unsupported recovery inventory.');
    if(files.length>1003)throw Error('Synthetic recovery inventory limit.');
  }
  return files;
}
async function describeFile(root,name){
  const path=join(root,...name.split('/')),info=await lstat(path);
  if(!info.isFile()||info.isSymbolicLink()||info.size>64*1024*1024)throw Error('Invalid recovery file.');
  if(!within(root,await realpath(path)))throw Error('Recovery file escapes its source directory.');
  const bytes=await readFile(path);return {bytes:bytes.length,sha256:sha256(bytes)};
}
function parseManifest(value){
  const parsed=manifestSchema.safeParse(value);if(!parsed.success)throw Error('Invalid synthetic recovery manifest.');
  assertPortableNames(['database.dump','roles.sql','recovery-set.json',...parsed.data.objects.map(objectFile)]);
  return parsed.data;
}
/** Called only after a consistent isolated fixture dump and explicit storage-byte capture. */
export async function createRecoveryManifest(directory,objects){
  const root=await realpath(resolve(directory));
  const entries=[];
  for(const item of objects){
    assertPortableNames([objectFile(item)]);
    const described=await describeFile(root,objectFile(item));
    if(described.bytes!==item.bytes)throw Error('Storage object size mismatch.');
    entries.push({bucket:item.bucket,path:item.path,...described});
  }
  const manifest=parseManifest({version:1,scope,database:await describeFile(root,'database.dump'),roles:await describeFile(root,'roles.sql'),objects:entries});
  await writeFile(join(root,'recovery-set.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
  await verifyRecoverySet(root);return manifest;
}
/** Authenticate the complete dump/roles/object inventory before executing any restore SQL. */
export async function verifyRecoverySet(directory){
  const root=await realpath(resolve(directory));
  const manifestFile=join(root,'recovery-set.json'),info=await lstat(manifestFile);
  if(!info.isFile()||info.isSymbolicLink()||info.size>1024*1024)throw Error('Invalid synthetic recovery manifest.');
  let value;try{value=JSON.parse(await readFile(manifestFile,'utf8'));}catch{throw Error('Invalid synthetic recovery manifest.');}
  const manifest=parseManifest(value);
  const expected=['database.dump','roles.sql','recovery-set.json',...manifest.objects.map(objectFile)].sort();
  if(JSON.stringify((await inventory(root)).sort())!==JSON.stringify(expected))throw Error('Missing or unexpected recovery inventory.');
  for(const [name,expectedFile] of [['database.dump',manifest.database],['roles.sql',manifest.roles],...manifest.objects.map(item=>[objectFile(item),item])]){
    const actual=await describeFile(root,name);
    if(actual.bytes!==expectedFile.bytes||actual.sha256!==expectedFile.sha256)throw Error('Recovery file size or checksum mismatch.');
  }
  return manifest;
}

/** Row totals alone cannot prove that private Storage object bytes were captured. */
export function reconcileObjects(value,storageRows,mediaRows){
  const manifest=parseManifest(value),objects=new Map(manifest.objects.map(item=>[item.bucket+'/'+item.path,item]));
  if(storageRows.length!==objects.size)throw Error('Storage object inventory mismatch.');
  const seen=new Set();
  for(const row of storageRows){
    const name=row.bucket_id+'/'+row.name;
    if(seen.has(name))throw Error('Duplicate storage object inventory.');seen.add(name);
    const entry=objects.get(name),size=row.metadata?.size;
    if(!entry||!(typeof size==='number'||typeof size==='string'&&/^\d+$/.test(size))||!Number.isSafeInteger(Number(size))||Number(size)!==entry.bytes)throw Error('Storage object metadata mismatch.');
  }
  for(const row of mediaRows){
    if(row.uploaded_at&&row.status!=='rejected'&&!objects.has('incident-media-raw/'+row.storage_path))throw Error('Missing raw media reference.');
    if(row.processed_path&&!objects.has('incident-media-processed/'+row.processed_path))throw Error('Missing processed media reference.');
  }
  return {objects:objects.size,media:mediaRows.length};
}
