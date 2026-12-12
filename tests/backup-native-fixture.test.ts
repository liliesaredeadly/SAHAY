import {PGlite} from '@electric-sql/pglite';
import {afterAll,expect,it} from 'vitest';
import {captureRecoveryState,recoveryStateDifferences,seedRecoveryFixture,verifyRecoveredAccess} from '../scripts/test-backup-recovery.mjs';
const database=new PGlite();
type RecoveryRow={name:string;count:number;sha256:string};
type SecurityTable={schema:string;name:string;owner:string;column_acl_semantics:Array<{column:string;grantor:string;grantee:string;privilege:string;grantable:boolean}>};
const table=(state:{rows:RecoveryRow[]},name:string)=>state.rows.find(row=>row.name===name);
afterAll(()=>database.close());
it('validates the native-drill synthetic fixtures, complete row digests, independent roles and lease-recovery assertions locally',async()=>{
  const fixture=await seedRecoveryFixture(database);
  const before=await captureRecoveryState(database);
  expect(table(before,'original_reports')?.count).toBe(3);
  expect(table(before,'private_report_sources')?.count).toBe(3);
  expect(table(before,'media_assets')?.count).toBe(1);
  expect(table(before,'objects')?.count).toBe(2);
  expect(before.roles).toHaveLength(3);
  expect(before.policies.length).toBeGreaterThan(0);
  expect(before.functions.length).toBeGreaterThan(0);
  const securityTables:SecurityTable[]=before.tables;
  const weather=securityTables.find(item=>item.schema==='public'&&item.name==='weather_areas');
  expect(weather?.owner).toBe('postgres');
  expect(weather?.column_acl_semantics).toHaveLength(7);
  expect(weather?.column_acl_semantics).toEqual(expect.arrayContaining(['owner_id','state','district','language','latitude','longitude','version'].map(column=>({column,grantor:'postgres',grantee:'authenticated',privilege:'SELECT',grantable:false}))));
  expect(securityTables.find(item=>item.schema==='public'&&item.name==='weather_notice_state')?.column_acl_semantics).toContainEqual({column:'touched_at',grantor:'postgres',grantee:'service_role',privilege:'SELECT',grantable:false});
  const verification=await verifyRecoveredAccess(database,fixture);
  expect(verification).toMatchObject({citizenIsolation:true,humanResolutionPreserved:true,expiredLeaseRecovered:true,staleGenerationRejected:true,aiCalls:0});
  // The audit digest must change after authorized recovery/read checks; row counts alone cannot detect content changes.
  const after=await captureRecoveryState(database);
  expect(table(after,'original_reports')?.count).toBe(3);
  expect(table(after,'processing_jobs')?.sha256).not.toBe(table(before,'processing_jobs')?.sha256);
},60000);

it('reports changed security/row hashes and counts without disclosing source values or SQL bodies',()=>{
  const secret='SYNTHETIC_PRIVATE_VALUE_NOT_FOR_LOGS';
  const before={tables:[],rows:[{schema:'public',name:'original_reports',count:3,sha256:'before'}],policies:[],roles:[],
    functions:[{nspname:'public',proname:'read_private_report_source',arguments:'p_report_id uuid',definition:secret}],sequences:[]};
  const after={...before,rows:[{schema:'public',name:'original_reports',count:2,sha256:'after'}],
    functions:[{...before.functions[0],definition:'CHANGED_PRIVATE_SQL'}]};
  const differences=recoveryStateDifferences(before,after);
  expect(differences.map(section=>section.section)).toEqual(['rows','functions']);
  expect(differences[0].changed[0].rowCounts).toEqual({expected:3,actual:2});
  const logged=JSON.stringify(differences);
  expect(logged).not.toContain(secret);expect(logged).not.toContain('CHANGED_PRIVATE_SQL');
  expect(logged).toContain('public.original_reports');expect(logged).toContain('expectedHash');
});

it('distinguishes raw ACL representation changes from independently expanded privilege equality without suppressing a mismatch',()=>{
  const permission={grantor:'postgres',grantee:'authenticated',privilege:'SELECT',grantable:false};
  const table={schema:'public',name:'incidents',acl:['raw-before'],acl_semantics:[permission]};
  const before={tables:[table],rows:[],policies:[],roles:[],functions:[],sequences:[]};
  const after={...before,tables:[{...table,acl:['raw-after']}]};
  const differences=recoveryStateDifferences(before,after);
  expect(differences).toHaveLength(1);expect(differences[0].changed[0].fields.map(field=>field.field)).toEqual(['acl']);
  expect(differences[0].changed[0].aclSemantics?.equal).toBe(true);
});

it('separates missing objects from record-order-only differences',()=>{
  const first={rolname:'anon',rolsuper:false},second={rolname:'authenticated',rolsuper:false};
  const before={tables:[],rows:[],policies:[],roles:[first,second],functions:[],sequences:[]};
  const ordering=recoveryStateDifferences(before,{...before,roles:[second,first]});
  expect(ordering[0].recordOrderingOnly).toBe(true);
  const missing=recoveryStateDifferences(before,{...before,roles:[first]});
  expect(missing[0].missing).toEqual(['authenticated']);expect(missing[0].recordOrderingOnly).toBe(false);
});
