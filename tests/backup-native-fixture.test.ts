import {PGlite} from '@electric-sql/pglite';
import {afterAll,expect,it} from 'vitest';
import {captureRecoveryState,seedRecoveryFixture,verifyRecoveredAccess} from '../scripts/test-backup-recovery.mjs';
const database=new PGlite();
type RecoveryRow={name:string;count:number;sha256:string};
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
  const verification=await verifyRecoveredAccess(database,fixture);
  expect(verification).toMatchObject({citizenIsolation:true,humanResolutionPreserved:true,expiredLeaseRecovered:true,staleGenerationRejected:true,aiCalls:0});
  // The audit digest must change after authorized recovery/read checks; row counts alone cannot detect content changes.
  const after=await captureRecoveryState(database);
  expect(table(after,'original_reports')?.count).toBe(3);
  expect(table(after,'processing_jobs')?.sha256).not.toBe(table(before,'processing_jobs')?.sha256);
},60000);
