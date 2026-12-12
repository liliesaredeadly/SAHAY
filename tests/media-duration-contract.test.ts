import {afterAll,beforeAll,describe,expect,it} from 'vitest';import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir,mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import ffmpeg from '@ffmpeg-installer/ffmpeg';
import {processAttachment} from '../domains/media/processing';import {validateMedia} from '../hooks/media-validation';
import {runPipeline} from '../packages/core/src/pipeline';
const owner='10000000-0000-4000-8000-000000000001';let db:PGlite,directory:string;
async function rpc(name:string,args:unknown[]){return (await db.query<{value:any}>(`SELECT public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args)).rows[0].value;}
async function identity(role:string){await db.exec('RESET ROLE');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[role==='authenticated'?owner:'',role]);await db.exec('SET ROLE '+role);}
beforeAll(async()=>{
 directory=await mkdtemp(join(tmpdir(),'sahay-duration-'));db=new PGlite();await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
 for(const file of (await readdir('supabase/migrations')).filter(name=>name.endsWith('.sql')&&(name<'20261212000000'||name.endsWith('_media_duration_contract.sql'))).sort())await db.exec(await readFile(join('supabase/migrations',file),'utf8'));
 const constraints=await db.query<{conname:string}>("SELECT conname FROM pg_constraint WHERE conrelid='public.media_assets'::regclass AND pg_get_constraintdef(oid) LIKE '%duration_seconds%'");
 expect(constraints.rows.map(row=>row.conname)).toEqual(['media_assets_check']);
 await db.query('INSERT INTO auth.users(id) VALUES($1)',[owner]);
},30000);
afterAll(async()=>{await db?.close();if(directory)await rm(directory,{recursive:true,force:true});});
describe('honest mux tolerance across decoder, preview and actual SQL',()=>{
 it('accepts the same measured boundary duration in the retained legacy analysis path',async()=>{
  const provider={name:'fixture',model:'fixture',configured:true,supportsVideo:true,generate:async()=>({model:'fixture',latencyMs:0,data:{languages:['en'],location:null,people:null,peopleText:null,injuries:null,resources:null,urgency:'unassessed',confidence:.5,reason:'Unknown',evidence:[],observations:[]}})};
  await expect(runPipeline({message:'',video:{dataUrl:'data:video/mp4;base64,AAAA',durationSeconds:30.1}},provider)).resolves.toMatchObject({priority:'unassessed'});
 });
 it.each([['video',30.1,'mp4'],['audio',60.1,'wav']] as const)('persists real accepted boundary %s without clamping its measured duration',async(kind,seconds,extension)=>{
  const path=join(directory,kind+'.'+extension);
  const args=kind==='video'?['-f','lavfi','-i','color=c=blue:s=16x16:r=24','-c:v','libx264','-pix_fmt','yuv420p']:['-f','lavfi','-i','sine=frequency=440:sample_rate=16000','-c:a','pcm_s16le'];
  await promisify(execFile)(ffmpeg.path,['-v','error','-y',...args,'-t',String(seconds),path],{windowsHide:true});
  const processed=await processAttachment(path,kind,directory,{maxFrames:0,extractAudio:false});
  expect(processed.durationSeconds).toBeGreaterThan(kind==='video'?30:60);
  expect(validateMedia({type:kind==='video'?'video/mp4':'audio/wav',size:processed.bytes},processed.durationSeconds!)).toBeNull();
  await identity('authenticated');const receipt=await rpc('submit_report',['',null,'web',crypto.randomUUID()]);
  const registered=await rpc('register_media',[receipt.report_id,kind,kind+'.'+extension,processed.mime,processed.bytes]);
  await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,$2)",[registered.storage_path,{size:processed.bytes,mimetype:processed.mime}]);await rpc('finalize_media',[registered.id]);
  await identity('service_role');const job=await rpc('claim_processing_job',['fixture']);
  await expect(rpc('update_processed_media',[job.id,job.attempts,registered.id,`${owner}/${receipt.report_id}/${registered.id}/normalized.${extension}`,processed.mime,processed.bytes,processed.durationSeconds,null,null])).resolves.toBe(true);
  expect(Number((await db.query<{duration_seconds:string}>('SELECT duration_seconds FROM media_assets WHERE id=$1',[registered.id])).rows[0].duration_seconds)).toBe(processed.durationSeconds);
 });
 it.each([['video/mp4',30.26],['audio/wav',60.26]] as const)('rejects preview values beyond the allowed mux overhead for %s', (type,duration)=>{expect(validateMedia({type,size:100},duration)).toBeTruthy();});
});
