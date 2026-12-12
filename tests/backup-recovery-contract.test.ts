import {mkdtemp,mkdir,readFile,writeFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,describe,expect,it} from 'vitest';
import {createRecoveryManifest,reconcileObjects,validateRecoveryEndpoints,verifyRecoverySet} from '../scripts/backup-recovery.mjs';
import {assertFreshRecoveryFixture} from '../scripts/test-backup-recovery.mjs';
const directories:string[]=[];
afterEach(async()=>{for(const path of directories)await rm(path,{recursive:true,force:true});directories.length=0;});
const source='postgres://postgres:synthetic@127.0.0.1:55439/sahay_recovery_source_test';
const target='postgres://postgres:synthetic@127.0.0.1:55440/sahay_recovery_restore_test';
const local={optIn:true,ci:false};
async function fixture(){
  const directory=await mkdtemp(join(tmpdir(),'sahay-recovery-contract-'));directories.push(directory);
  await mkdir(join(directory,'objects','incident-media-raw'),{recursive:true});
  await writeFile(join(directory,'database.dump'),'SYNTHETIC DUMP');
  await writeFile(join(directory,'roles.sql'),'-- SYNTHETIC ROLES');
  await writeFile(join(directory,'objects','incident-media-raw','source.bin'),'SYNTHETIC SOURCE');
  const objects=[{bucket:'incident-media-raw',path:'source.bin',bytes:16}];
  const manifest=await createRecoveryManifest(directory,objects);
  return {directory,manifest,objects};
}
describe('synthetic PostgreSQL restore endpoint guard',()=>{
  it('requires explicit opt-in before any disposable endpoint is accepted',()=>{
    expect(()=>validateRecoveryEndpoints(source,target,{optIn:false,ci:false})).toThrow(/opt.in/i);
  });
  it('accepts separate loopback fixture servers and exact dedicated databases',()=>{
    const result=validateRecoveryEndpoints(source,target,local);
    expect(result.source.pathname).toBe('/sahay_recovery_source_test');
    expect(result.target.port).toBe('55440');
  });
  it.each([
    ['postgres://postgres:synthetic@project.supabase.co:5432/sahay_recovery_source_test',target],
    [source,target.replace('sahay_recovery_restore_test','postgres')],
    [source,target.replace('55440','55439')],
    [source,target+'?options=-csearch_path%3Dpublic'],
    ['https://127.0.0.1:55439/sahay_recovery_source_test',target],
  ])('rejects remote, shared-server, wrong-database or option-bearing targets: %s', (first,second)=>{
    expect(()=>validateRecoveryEndpoints(first,second,local)).toThrow();
  });
  it('allows only the two dedicated CI service hostnames in CI mode',()=>{
    expect(()=>validateRecoveryEndpoints(source.replace('127.0.0.1:55439','sahay-recovery-source'),target.replace('127.0.0.1:55440','sahay-recovery-target'),{optIn:true,ci:true})).not.toThrow();
    expect(()=>validateRecoveryEndpoints(source.replace('127.0.0.1:55439','untrusted-service'),target,{optIn:true,ci:true})).toThrow();
  });
  it.each([
    {database:'postgres',version:170012,system_id:'1234',occupied:false},
    {database:'sahay_recovery_restore_test',version:190000,system_id:'1234',occupied:false},
    {database:'sahay_recovery_restore_test',version:170012,system_id:'',occupied:false},
    {database:'sahay_recovery_restore_test',version:170012,system_id:'1234',occupied:true},
  ])('rejects a wrong, unsupported or nonempty fixture using read-only preflight queries: %j',async row=>{
    const statements:string[]=[];
    const client={query:async(sql:string)=>{statements.push(sql);return {rows:[statements.length===1?row:{occupied:row.occupied}]};}};
    await expect(assertFreshRecoveryFixture(client,'sahay_recovery_restore_test')).rejects.toThrow();
    expect(statements.every(sql=>sql.startsWith('SELECT '))).toBe(true);
  });
});
describe('complete local recovery-set verification',()=>{
  it('verifies dump, role file and exact object bytes before database restore',async()=>{
    const {directory}=await fixture();
    const verified=await verifyRecoverySet(directory);
    expect(verified.objects).toHaveLength(1);expect(verified.scope).toBe('synthetic-native-postgres-fixture');
  });
  it.each(['database.dump','roles.sql','objects/incident-media-raw/source.bin'])('rejects changed recovery content: %s',async path=>{
    const {directory}=await fixture();await writeFile(join(directory,path),'CORRUPTED');
    await expect(verifyRecoverySet(directory)).rejects.toThrow(/checksum|size/i);
  });
  it('rejects a missing object instead of declaring a metadata-only set recoverable',async()=>{
    const {directory}=await fixture();await rm(join(directory,'objects','incident-media-raw','source.bin'));
    await expect(verifyRecoverySet(directory)).rejects.toThrow(/missing|inventory/i);
  });
  it('rejects unexpected objects omitted from the manifest',async()=>{
    const {directory}=await fixture();await writeFile(join(directory,'objects','incident-media-raw','unlisted.bin'),'EXTRA');
    await expect(verifyRecoverySet(directory)).rejects.toThrow(/inventory/i);
  });
  it('rejects a linked parent escaping the capture directory before reading its object bytes',async()=>{
    const {directory}=await fixture();
    const outside=await mkdtemp(join(tmpdir(),'sahay-recovery-outside-'));directories.push(outside);
    await writeFile(join(outside,'source.bin'),'SYNTHETIC OUTSIDE CONTENT');
    const parent=join(directory,'objects','incident-media-raw');await rm(parent,{recursive:true,force:true});
    await symlink(outside,parent,process.platform==='win32'?'junction':'dir');
    await expect(createRecoveryManifest(directory,[{bucket:'incident-media-raw',path:'source.bin',bytes:16}])).rejects.toThrow(/escapes/i);
  });
  it('rejects path traversal and unrecognized manifest keys before reading payloads',async()=>{
    const {directory}=await fixture();const path=join(directory,'recovery-set.json');
    const manifest=JSON.parse(await readFile(path,'utf8'));manifest.objects[0].path='../outside';manifest.untrusted=true;
    await writeFile(path,JSON.stringify(manifest));
    await expect(verifyRecoverySet(directory)).rejects.toThrow(/manifest|filename/i);
  });
  it('does not accept a manifest which omits a database-referenced object',async()=>{
    const {manifest}=await fixture();
    expect(()=>reconcileObjects({...manifest,objects:[]},[{bucket_id:'incident-media-raw',name:'source.bin',metadata:{size:16}}],[])).toThrow(/object/i);
  });
  it('checks raw and processed media references independently of storage row totals',async()=>{
    const {manifest}=await fixture();
    const storage=[{bucket_id:'incident-media-raw',name:'source.bin',metadata:{size:16}}];
    expect(()=>reconcileObjects(manifest,storage,[{storage_path:'source.bin',processed_path:'missing.bin',uploaded_at:'2026-12-13T00:00:00Z',status:'ready'}])).toThrow(/processed|reference/i);
    expect(()=>reconcileObjects(manifest,storage,[{storage_path:'source.bin',processed_path:null,uploaded_at:'2026-12-13T00:00:00Z',status:'ready'}])).not.toThrow();
  });
  it('rejects duplicate storage rows which could hide an omitted object behind equal totals',async()=>{
    const {manifest}=await fixture();
    const two={...manifest,objects:[...manifest.objects,{...manifest.objects[0],bucket:'incident-media-processed',path:'second.bin'}]};
    const duplicate={bucket_id:'incident-media-raw',name:'source.bin',metadata:{size:16}};
    expect(()=>reconcileObjects(two,[duplicate,duplicate],[])).toThrow(/duplicate|inventory/i);
  });
  it('rejects missing numeric size metadata instead of coercing null to an empty object size',async()=>{
    const {manifest}=await fixture();
    const empty={...manifest,objects:[{...manifest.objects[0],bytes:0}]};
    expect(()=>reconcileObjects(empty,[{bucket_id:'incident-media-raw',name:'source.bin',metadata:{size:null}}],[])).toThrow(/metadata/i);
  });
});
