import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify,isDeepStrictEqual} from 'node:util';
import {mkdir,mkdtemp,readFile,readdir,writeFile,rm,realpath} from 'node:fs/promises';
import {join,resolve,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {createBackup,restoreBackup} from './backup-archive.mjs';
import {createRecoveryManifest,reconcileObjects,validateRecoveryEndpoints,verifyRecoverySet} from './backup-recovery.mjs';

const run=promisify(execFile),schemas=['public','auth','storage'];
const quote=value=>'"'+value.replaceAll('"','""')+'"';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fieldDigest=value=>digest({present:value!==undefined,value});
const execute=(client,sql)=>client.exec?client.exec(sql):client.query(sql);
async function identity(client,id='',role='authenticated'){
  assert(['authenticated','anon','service_role'].includes(role));
  await execute(client,'RESET ROLE');
  await client.query("SELECT set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,role]);
  await execute(client,'SET ROLE '+role);
}
async function rpc(client,name,args=[]){
  assert(/^[a-z_]+$/.test(name));
  return (await client.query('SELECT public.'+name+'('+args.map((_,index)=>'$'+(index+1)).join(',')+') AS value',args)).rows[0].value;
}

export async function seedRecoveryFixture(client){
  await execute(client,await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));
  const migrations=(await readdir('supabase/migrations')).filter(file=>file.endsWith('.sql')).sort();
  for(const file of migrations)await execute(client,await readFile(join('supabase/migrations',file),'utf8'));
  const [owner,other,operator,administrator]=Array.from({length:4},()=>randomUUID());
  for(const id of [owner,other,operator,administrator])await client.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',[id,id+'@synthetic.invalid']);
  await client.query("UPDATE profiles SET role='operator' WHERE id=$1",[operator]);
  await client.query("UPDATE profiles SET role='administrator' WHERE id=$1",[administrator]);
  const sources=['  SYNTHETIC ONLY\r\nবাংলা मदद 💧  ','SYNTHETIC resolved source','SYNTHETIC independent citizen source'];
  const receipts=[];
  for(const [index,text] of sources.entries()){
    await identity(client,index===2?other:owner);
    receipts.push(await rpc(client,'submit_report',[text,'Synthetic school '+index,'web',randomUUID()]));
  }
  await identity(client,operator);
  const edited=await rpc(client,'review_incident',[receipts[1].incident_id,1,'edit',{title:'Human verified synthetic incident',severity:'S2',needs:[{domain:'medical',title:'Synthetic reviewed need',urgency:'U2'}]},'Synthetic operator checked evidence']);
  await rpc(client,'review_incident',[receipts[1].incident_id,edited.version,'confirm',{},'Synthetic human confirmation']);
  const need=(await client.query('SELECT id,version FROM humanitarian_needs WHERE incident_id=$1',[receipts[1].incident_id])).rows[0];
  await rpc(client,'transition_need',[need.id,need.version,'RESOLVED','Synthetic human confirmed completion']);
  await identity(client,owner);
  const raw=Buffer.from('SYNTHETIC RAW OBJECT'),processed=Buffer.from('SYNTHETIC PROCESSED OBJECT');
  const media=await rpc(client,'register_media',[receipts[0].report_id,'image','synthetic.png','image/png',raw.length]);
  await client.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-raw',$1,$2)",[media.storage_path,{size:raw.length,mimetype:'image/png'}]);
  await rpc(client,'finalize_media',[media.id]);
  await execute(client,'RESET ROLE');
  const processedPath=media.storage_path+'.processed.png';
  await client.query("UPDATE media_assets SET processed_path=$2,status='ready' WHERE id=$1",[media.id,processedPath]);
  await client.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('incident-media-processed',$1,$2)",[processedPath,{size:processed.length,mimetype:'image/png'}]);
  await client.query("UPDATE processing_jobs SET available_at=now()+interval '1 hour' WHERE report_id=ANY($1::uuid[])",[receipts.map(item=>item.report_id)]);
  await client.query('UPDATE processing_jobs SET available_at=now() WHERE report_id=$1',[receipts[0].report_id]);
  await identity(client,'','service_role');
  const expired=await rpc(client,'claim_processing_job',['synthetic-before-backup']);
  assert.equal(expired.report_id,receipts[0].report_id);
  await execute(client,'RESET ROLE');
  await client.query("UPDATE processing_jobs SET lease_until=now()-interval '1 minute' WHERE id=$1",[expired.id]);
  const objects=[{bucket:'incident-media-raw',path:media.storage_path,bytes:raw},{bucket:'incident-media-processed',path:processedPath,bytes:processed}];
  return {owner,other,operator,administrator,sources,receipts,expired,objects,migrations:migrations.length};
}

/** Compare complete synthetic rows and security definitions, not only counts. */
export async function captureRecoveryState(client){
  const aclSemantics=(acl,type,owner)=>`(SELECT coalesce(jsonb_agg(jsonb_build_object('grantor',pg_get_userbyid(a.grantor),'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM aclexplode(CASE WHEN ${acl} IS NULL THEN acldefault('${type}',${owner}) WHEN cardinality(${acl})>0 THEN ${acl} END) a) AS acl_semantics`;
  const columnAcl="(SELECT coalesce(jsonb_agg(jsonb_build_object('column',att.attname,'grantor',pg_get_userbyid(a.grantor),'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY att.attname,pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable),'[]'::jsonb) FROM pg_attribute att CROSS JOIN LATERAL aclexplode(CASE WHEN cardinality(att.attacl)>0 THEN att.attacl END) a WHERE att.attrelid=c.oid AND att.attnum>0 AND NOT att.attisdropped) AS column_acl_semantics";
  const tables=(await client.query("SELECT n.nspname AS schema,c.relname AS name,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,ARRAY(SELECT value::text FROM unnest(c.relacl) value ORDER BY value::text) AS acl,"+aclSemantics('c.relacl','r','c.relowner')+','+columnAcl+" FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=ANY($1::text[]) AND c.relkind='r' ORDER BY n.nspname,c.relname",[schemas])).rows;
  const rows=[];
  for(const table of tables){
    const values=(await client.query('SELECT to_jsonb(row)::text AS value FROM '+quote(table.schema)+'.'+quote(table.name)+' row ORDER BY to_jsonb(row)::text COLLATE "C"')).rows.map(row=>row.value);
    rows.push({schema:table.schema,name:table.name,count:values.length,sha256:digest(values)});
  }
  const policies=(await client.query('SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname=ANY($1::text[]) ORDER BY schemaname,tablename,policyname',[schemas])).rows;
  const roles=(await client.query("SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolinherit FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') ORDER BY rolname")).rows;
  const functions=(await client.query('SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS arguments,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proconfig,ARRAY(SELECT value::text FROM unnest(p.proacl) value ORDER BY value::text) AS acl,'+aclSemantics('p.proacl','f','p.proowner')+',pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=ANY($1::text[]) ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)',[schemas])).rows;
  const sequences=(await client.query('SELECT schemaname,sequencename,start_value,min_value,max_value,increment_by,cycle,last_value FROM pg_sequences WHERE schemaname=ANY($1::text[]) ORDER BY schemaname,sequencename',[schemas])).rows;
  return {tables,rows,policies,roles,functions,sequences};
}

/** Diagnose strict reconciliation without logging citizen rows, SQL bodies, grants or connection details. */
export function recoveryStateDifferences(expected,actual){
  const names={tables:item=>item.schema+'.'+item.name,rows:item=>item.schema+'.'+item.name,
    policies:item=>item.schemaname+'.'+item.tablename+'.'+item.policyname,roles:item=>item.rolname,
    functions:item=>item.nspname+'.'+item.proname+'('+item.arguments+')',sequences:item=>item.schemaname+'.'+item.sequencename};
  const differences=[];
  for(const [section,name] of Object.entries(names)){
    const before=expected[section],after=actual[section];
    if(isDeepStrictEqual(before,after))continue;
    const left=new Map((before??[]).map(item=>[name(item),item])),right=new Map((after??[]).map(item=>[name(item),item]));
    const missing=[...left.keys()].filter(key=>!right.has(key)),extra=[...right.keys()].filter(key=>!left.has(key));
    const changed=[];
    for(const [key,value] of left){
      const restored=right.get(key);if(!restored||isDeepStrictEqual(value,restored))continue;
      const fields=[...new Set([...Object.keys(value),...Object.keys(restored)])].sort().filter(field=>!isDeepStrictEqual(value[field],restored[field]))
        .map(field=>({field,expectedHash:fieldDigest(value[field]),actualHash:fieldDigest(restored[field])}));
      /** @type {{name:string,expectedHash:string,actualHash:string,fields:Array<{field:string,expectedHash:string,actualHash:string}>,rowCounts?:{expected:number,actual:number},aclSemantics?:{equal:boolean,expectedCount:number,actualCount:number,expectedHash:string,actualHash:string}}} */
      const entry={name:key,expectedHash:fieldDigest(value),actualHash:fieldDigest(restored),fields};
      if(Array.isArray(value.acl_semantics)&&Array.isArray(restored.acl_semantics))entry.aclSemantics={equal:isDeepStrictEqual(value.acl_semantics,restored.acl_semantics),expectedCount:value.acl_semantics.length,actualCount:restored.acl_semantics.length,expectedHash:fieldDigest(value.acl_semantics),actualHash:fieldDigest(restored.acl_semantics)};
      if(Number.isInteger(value.count)&&Number.isInteger(restored.count))entry.rowCounts={expected:value.count,actual:restored.count};
      changed.push(entry);
    }
    differences.push({section,expectedCount:before?.length??0,actualCount:after?.length??0,expectedHash:fieldDigest(before),actualHash:fieldDigest(after),recordOrderingOnly:Array.isArray(before)&&Array.isArray(after)&&!missing.length&&!extra.length&&!changed.length,
      missing:missing.slice(0,30),extra:extra.slice(0,30),changed:changed.slice(0,30),changedCount:changed.length,truncated:missing.length>30||extra.length>30||changed.length>30});
  }
  return differences;
}

function canonicalGrants(grants,kind,column=false){
  assert(Array.isArray(grants),'Canonical ACL arrays must be explicitly present.');
  const privileges=kind==='function'?['EXECUTE']:column?['INSERT','SELECT','UPDATE','REFERENCES']:['INSERT','SELECT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'];
  const keys=(column?['column','grantor','grantee','privilege','grantable']:['grantor','grantee','privilege','grantable']).sort();
  const seen=new Set();
  const entries=grants.map(entry=>{
    assert(entry&&typeof entry==='object'&&!Array.isArray(entry));assert.deepEqual(Object.keys(entry).sort(),keys);
    for(const name of column?['column','grantor','grantee']:['grantor','grantee'])assert(typeof entry[name]==='string'&&entry[name].trim());
    assert(privileges.includes(entry.privilege));assert.equal(typeof entry.grantable,'boolean');
    const identity=JSON.stringify([column?entry.column:null,entry.grantor,entry.grantee,entry.privilege]);
    assert(!seen.has(identity),'Duplicate canonical privilege.');seen.add(identity);
    return {...entry};
  });
  return entries.sort((first,second)=>{const left=JSON.stringify([column?first.column:null,first.grantor,first.grantee,first.privilege,first.grantable]),right=JSON.stringify([column?second.column:null,second.grantor,second.grantee,second.privilege,second.grantable]);return left<right?-1:left>right?1:0;});
}
export function canonicalRecoveryState(state){
  for(const section of ['tables','rows','policies','roles','functions','sequences'])assert(Array.isArray(state?.[section]),'Complete recovery-state sections are required.');
  const objects=(entries,kind)=>entries.map(entry=>{
    assert(typeof entry.owner==='string'&&entry.owner.trim(),'An explicit object owner is required.');
    const {acl:_rawAcl,...record}=entry;
    const result={...record,acl_semantics:canonicalGrants(entry.acl_semantics,kind)};
    if(kind==='table')result.column_acl_semantics=canonicalGrants(entry.column_acl_semantics,kind,true);
    return result;
  });
  return {...state,tables:objects(state.tables,'table'),functions:objects(state.functions,'function')};
}
export function assertRecoveryState(expected,actual){
  assert.deepEqual(canonicalRecoveryState(actual),canonicalRecoveryState(expected),'Restored canonical security and row/sequence digests must match the source.');
}

export async function verifyRecoveredAccess(client,fixture){
  const {owner,other,operator,administrator,receipts,sources,expired}=fixture;
  await identity(client,owner);
  assert.deepEqual((await client.query('SELECT id FROM original_reports ORDER BY id')).rows.map(row=>row.id).sort(),receipts.slice(0,2).map(item=>item.report_id).sort());
  assert.equal((await rpc(client,'read_private_report_source',[receipts[0].report_id])).text,sources[0]);
  await assert.rejects(rpc(client,'read_private_report_source',[receipts[2].report_id]),/FORBIDDEN/);
  await assert.rejects(client.query('SELECT text FROM private_report_sources'),/permission denied/);
  await identity(client,other);
  assert.deepEqual((await client.query('SELECT id FROM original_reports')).rows,[{id:receipts[2].report_id}]);
  await assert.rejects(rpc(client,'read_private_report_source',[receipts[0].report_id]),/FORBIDDEN/);
  for(const id of [operator,administrator]){
    await identity(client,id);
    assert.equal((await client.query('SELECT id FROM original_reports')).rows.length,3);
    assert.equal((await rpc(client,'read_private_report_source',[receipts[0].report_id])).text,sources[0]);
  }
  await identity(client,'','anon');await assert.rejects(client.query('SELECT * FROM original_reports'),/permission denied/);
  await identity(client,'','service_role');await assert.rejects(client.query('SELECT text FROM private_report_sources'),/permission denied/);
  const reclaimed=await rpc(client,'claim_processing_job',['synthetic-after-restore']);
  assert.equal(reclaimed.id,expired.id);assert(reclaimed.attempts>expired.attempts);
  assert.equal((await rpc(client,'finish_processing_job',[expired.id,expired.attempts,{},null])).applied,false);
  await execute(client,'RESET ROLE');
  const closed=(await client.query('SELECT status,verification_status,human_edited FROM incidents WHERE id=$1',[receipts[1].incident_id])).rows[0];
  assert.deepEqual(closed,{status:'resolved',verification_status:'confirmed',human_edited:true});
  assert.equal((await client.query('SELECT id FROM original_reports')).rows.length,3);
  assert.equal((await client.query("SELECT coalesce(sum(count),0)::integer AS count FROM ai_usage WHERE id='global'")).rows[0].count,0);
  return {citizenIsolation:true,operatorAndAdministratorAccess:true,privateSourceDeniedDirect:true,anonymousDenied:true,humanResolutionPreserved:true,expiredLeaseRecovered:true,staleGenerationRejected:true,aiCalls:0};
}

export async function assertFreshRecoveryFixture(client,database){
  const row=(await client.query('SELECT current_database() AS database,current_setting(\'server_version_num\')::integer AS version,(SELECT system_identifier::text FROM pg_control_system()) AS system_id')).rows[0];
  assert.equal(row.database,database);assert(row.version>=170000&&row.version<180000,'PostgreSQL17 fixtures are required.');
  assert.match(row.system_id,/^\d+$/,'A fixture cluster identity is required.');
  const occupied=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname NOT LIKE 'pg_%') OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AS occupied")).rows[0].occupied;
  assert.equal(occupied,false,'Fixture is not empty; no mutation is permitted.');
  return row;
}
function toolEnv(url){
  // Only a generated synthetic fixture password is passed to PostgreSQL clients; it is never an argument or log.
  return {PATH:process.env.PATH,PGHOST:url.hostname.replace(/^\[|\]$/g,''),PGPORT:url.port||'5432',PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),PGDATABASE:url.pathname.slice(1),PGCONNECT_TIMEOUT:'5',PGOPTIONS:'-c statement_timeout=60000',SYSTEMROOT:process.env.SYSTEMROOT,WINDIR:process.env.WINDIR};
}
async function nativeTool(name,args,url){
  return run(name,args,{env:toolEnv(url),timeout:90_000,maxBuffer:1024*1024,windowsHide:true});
}
function recoveryFailure(stage,error){
  const codes=['ENOENT','EACCES','EPERM','ENOSPC','ECONNREFUSED','ENOTFOUND','ETIMEDOUT','ERR_ASSERTION','23505','42501','42P01','42P07','42710','57014','28P01'];
  const code=codes.includes(error?.code)?error.code:Number.isInteger(error?.code)?'CLIENT_COMMAND':'VALIDATION';
  return Object.assign(Error('Synthetic recovery failed.'),{name:'SyntheticRecoveryError',stage,safeCode:code});
}

export async function runNativeRecovery(){
  const clients=[],key=randomBytes(32);let directory,stage='configuration';
  const started=Date.now();
  try{
    const urls=validateRecoveryEndpoints(process.env.SAHAY_RECOVERY_SOURCE_URL,process.env.SAHAY_RECOVERY_TARGET_URL,{optIn:process.env.SAHAY_RUN_SYNTHETIC_RESTORE==='yes',ci:process.env.GITHUB_ACTIONS==='true'});
    stage='client-tools';
    for(const name of ['pg_dump','pg_restore'])assert.match((await nativeTool(name,['--version'],urls.source)).stdout,/PostgreSQL\) 17\./,'Matching PostgreSQL17 client tools are required.');
    stage='connect';
    for(const url of [urls.source,urls.target]){const client=new pg.Client({connectionString:url.href,connectionTimeoutMillis:5000,statement_timeout:60_000});await client.connect();clients.push(client);}
    const [source,target]=clients;
    stage='fixture-guards';
    const beforeSource=await assertFreshRecoveryFixture(source,'sahay_recovery_source_test'),beforeTarget=await assertFreshRecoveryFixture(target,'sahay_recovery_restore_test');
    assert.notEqual(beforeSource.system_id,beforeTarget.system_id,'Source and target must be separate disposable clusters.');
    stage='seed';const fixture=await seedRecoveryFixture(source);
    stage='artifacts';await mkdir('.data',{recursive:true});
    const parent=await realpath(resolve('.data'));directory=await mkdtemp(join(parent,'synthetic-restore-'));
    const input=join(directory,'exports'),archive=join(directory,'encrypted'),output=join(directory,'restored');await mkdir(input);
    for(const item of fixture.objects){const path=join(input,'objects',item.bucket,...item.path.split('/'));await mkdir(resolve(path,'..'),{recursive:true});await writeFile(path,item.bytes);}
    const roles="CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;\n";
    await writeFile(join(input,'roles.sql'),roles,{flag:'wx',mode:0o600});
    stage='snapshot-dump';await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot=(await source.query('SELECT pg_export_snapshot() AS snapshot')).rows[0].snapshot;
    const baseline=await captureRecoveryState(source);
    const storage=(await source.query('SELECT bucket_id,name,metadata FROM storage.objects ORDER BY bucket_id,name')).rows;
    const media=(await source.query('SELECT storage_path,processed_path,uploaded_at,status FROM media_assets ORDER BY id')).rows;
    await nativeTool('pg_dump',['--no-password','--format=custom','--snapshot='+snapshot,'--file='+join(input,'database.dump')],urls.source);
    await source.query('COMMIT');
    stage='manifest';const manifest=await createRecoveryManifest(input,fixture.objects.map(item=>({...item,bytes:item.bytes.length})));
    reconcileObjects(manifest,storage,media);
    stage='encrypt';await createBackup(input,archive,key);
    stage='decrypt';await restoreBackup(archive,output,key);
    const restoredManifest=await verifyRecoverySet(output);reconcileObjects(restoredManifest,storage,media);
    // Recheck emptiness immediately before SQL. Never clean, drop, or overwrite an existing target.
    stage='restore-guard';await assertFreshRecoveryFixture(target,'sahay_recovery_restore_test');
    stage='restore-roles';await target.query(await readFile(join(output,'roles.sql'),'utf8'));
    stage='restore-database';await nativeTool('pg_restore',['--no-password','--exit-on-error','--single-transaction','--dbname=sahay_recovery_restore_test',join(output,'database.dump')],urls.target);
    stage='reconcile';
    const restoredState=await captureRecoveryState(target),differences=recoveryStateDifferences(canonicalRecoveryState(baseline),canonicalRecoveryState(restoredState));
    if(differences.length){
      const diagnostics={event:'synthetic_recovery_mismatch',sections:differences};
      console.error(JSON.stringify(diagnostics));
      await writeFile('.data/native-recovery-mismatch.json',JSON.stringify(diagnostics,null,2)+'\n');
    }
    assertRecoveryState(baseline,restoredState);
    const representations=recoveryStateDifferences(baseline,restoredState);
    if(representations.length)console.log(JSON.stringify({event:'synthetic_recovery_equivalent_acl_representation',sections:representations}));
    reconcileObjects(restoredManifest,(await target.query('SELECT bucket_id,name,metadata FROM storage.objects')).rows,(await target.query('SELECT storage_path,processed_path,uploaded_at,status FROM media_assets')).rows);
    stage='access-queue';const access=await verifyRecoveredAccess(target,fixture);
    const summary={scope:'isolated synthetic native PostgreSQL17 logical restore',separateClusters:true,migrations:fixture.migrations,tables:baseline.rows.length,rows:baseline.rows.reduce((sum,item)=>sum+item.count,0),objects:restoredManifest.objects.length,exactRowAndSecurityDigests:true,...access,durationMs:Date.now()-started,hostedBackupVerified:false,offsiteRecoveryVerified:false};
    stage='summary';await writeFile('.data/native-recovery-result.json',JSON.stringify(summary,null,2)+'\n');
    console.log(JSON.stringify(summary));return summary;
  }catch(error){throw recoveryFailure(stage,error);
  }finally{
    key.fill(0);await Promise.allSettled(clients.map(client=>client.end()));
    try{if(directory){const parent=await realpath(resolve('.data')),actual=await realpath(directory),part=relative(parent,actual);assert(part.startsWith('synthetic-restore-')&&!part.includes(sep)&&actual!==parent);await rm(actual,{recursive:true,force:true});}}catch(error){throw recoveryFailure('cleanup',error);}
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{await runNativeRecovery();}catch(error){console.error(`Synthetic native restore failed (stage=${error.stage}, code=${error.safeCode}). Check dedicated empty PostgreSQL17 fixtures and recovery integrity. No production restore is supported by this command.`);process.exitCode=1;}
}
