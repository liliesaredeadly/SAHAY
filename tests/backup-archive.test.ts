import {mkdtemp,mkdir,readFile,writeFile,readdir,rm,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {afterEach,expect,it} from 'vitest';
import {assertPortableNames,createBackup,restoreBackup} from '../scripts/backup-archive.mjs';
let paths:string[]=[];
afterEach(async()=>{for(const path of paths)await rm(path,{recursive:true,force:true});paths=[];});
async function fixture(){const root=await mkdtemp(join(tmpdir(),'sahay-backup-fixture-'));paths.push(root);const input=join(root,'input');await mkdir(join(input,'objects'),{recursive:true});await writeFile(join(input,'schema.sql'),'-- synthetic schema');await writeFile(join(input,'empty.sql'),'');await writeFile(join(input,'objects','source.bin'),'SYNTHETIC PRIVATE ORIGINAL');return {root,input,key:randomBytes(32)};}
it('authenticates encrypted files and manifest, restoring exact bytes without plaintext in the archive',async()=>{
 const {root,input,key}=await fixture(),archive=join(root,'backup'),output=join(root,'restored');
 await createBackup(input,archive,key);
 for(const file of await readdir(archive))expect((await readFile(join(archive,file))).includes(Buffer.from('SYNTHETIC PRIVATE ORIGINAL'))).toBe(false);
 await restoreBackup(archive,output,key);
 expect(await readFile(join(output,'objects','source.bin'),'utf8')).toBe('SYNTHETIC PRIVATE ORIGINAL');
 expect(await readFile(join(output,'empty.sql'),'utf8')).toBe('');
 await expect(restoreBackup(archive,output,key)).rejects.toThrow(/exists/i);
});
it('wrong keys or tampering never publish a partial restored directory',async()=>{
 const {root,input,key}=await fixture(),archive=join(root,'backup');await createBackup(input,archive,key);
 await expect(restoreBackup(archive,join(root,'wrong'),randomBytes(32))).rejects.toThrow();
 const cipher=(await readdir(archive)).find((f:string)=>f.endsWith('.enc')&&f!=='manifest.enc')!;
 const bytes=await readFile(join(archive,cipher));bytes[25]^=1;await writeFile(join(archive,cipher),bytes);
 await expect(restoreBackup(archive,join(root,'tampered'),key)).rejects.toThrow();
 expect(await readdir(root)).toEqual(expect.not.arrayContaining(['wrong','tampered']));
});
it('does not back up into its own source or overwrite an existing backup',async()=>{
 const {root,input,key}=await fixture();
 await expect(createBackup(input,join(input,'backup'),key)).rejects.toThrow(/inside/i);
 const archive=join(root,'backup');await createBackup(input,archive,key);
 await expect(createBackup(input,archive,key)).rejects.toThrow(/exists/i);
});
it('rejects case collisions and unsupported portable names before publishing an archive',()=>{
 expect(()=>assertPortableNames(['A.txt','a.txt'])).toThrow(/duplicate/i);
 expect(()=>assertPortableNames(['Folder/a.txt','folder/b.txt'])).toThrow(/duplicate/i);
 expect(()=>assertPortableNames(['folder','folder/a.txt'])).toThrow(/duplicate/i);
 for(const name of ['CON','folder/trailing.','folder/trailing ','file?.txt','../outside'])expect(()=>assertPortableNames([name])).toThrow(/filename/i);
 expect(()=>assertPortableNames(['objects/বাংলা.txt','schema.sql'])).not.toThrow();
});
it('resolves a destination junction before enforcing source separation',async()=>{
 const {root,input,key}=await fixture(),alias=join(root,'alias');
 await symlink(input,alias,process.platform==='win32'?'junction':'dir');
 await expect(createBackup(input,join(alias,'backup'),key)).rejects.toThrow(/inside/i);
 expect(await readdir(input)).not.toContain('backup');
});
