import {expect,it} from 'vitest';
import {assertRecoveryState} from '../scripts/test-backup-recovery.mjs';
function fixture(){
  return {tables:[{schema:'public',name:'weather_areas',owner:'postgres',rls:true,force_rls:false,acl:[] as string[],
    acl_semantics:['INSERT','SELECT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'].map(privilege=>({grantor:'postgres',grantee:'postgres',privilege,grantable:false})),
    column_acl_semantics:[{column:'owner_id',grantor:'postgres',grantee:'authenticated',privilege:'SELECT',grantable:false}]}],
    rows:[{schema:'public',name:'weather_areas',count:3,sha256:'a'.repeat(64)}],
    policies:[{schemaname:'public',tablename:'weather_areas',policyname:'owner_read',qual:'auth.uid() = owner_id'}],
    roles:[{rolname:'authenticated',rolcanlogin:false,rolsuper:false,rolbypassrls:false}],
    functions:[{nspname:'public',proname:'read_private_report_source',arguments:'p_report_id uuid',owner:'postgres',prosecdef:true,proconfig:['search_path=public, pg_temp'],acl:[] as string[],
      acl_semantics:[{grantor:'postgres',grantee:'authenticated',privilege:'EXECUTE',grantable:false}],definition:'SYNTHETIC FUNCTION DEFINITION'}],
    sequences:[{schemaname:'public',sequencename:'synthetic_sequence',last_value:'9'}]};
}
type State=ReturnType<typeof fixture>;
it('accepts equivalent NULL/default and explicit raw ACL representations only when complete expanded privileges agree',()=>{
  const before=fixture(),after=structuredClone(before);
  after.tables[0].acl=['postgres=arwdDxtm/postgres'];
  after.functions[0].acl=['authenticated=X/postgres'];
  expect(()=>assertRecoveryState(before,after)).not.toThrow();
});
it('accepts only representation ordering differences within complete canonical grants',()=>{
  const before=fixture(),after=structuredClone(before);after.tables[0].acl_semantics.reverse();
  expect(()=>assertRecoveryState(before,after)).not.toThrow();
});
it('accepts explicit empty canonical grants rather than treating null as a default',()=>{
  const state=fixture();state.tables[0].column_acl_semantics=[];state.functions[0].acl_semantics=[];
  expect(()=>assertRecoveryState(state,structuredClone(state))).not.toThrow();
});
const changes:Array<[string,(state:State)=>void]>=[
  ['table privilege',state=>{state.tables[0].acl_semantics.pop();}],
  ['grant option',state=>{state.tables[0].acl_semantics[0].grantable=true;}],
  ['grantor',state=>{state.tables[0].acl_semantics[0].grantor='other_grantor';}],
  ['grantee',state=>{state.tables[0].acl_semantics[0].grantee='service_role';}],
  ['table owner',state=>{state.tables[0].owner='service_role';}],
  ['RLS flag',state=>{state.tables[0].rls=false;}],
  ['column privilege',state=>{state.tables[0].column_acl_semantics[0].privilege='UPDATE';}],
  ['column grantee',state=>{state.tables[0].column_acl_semantics[0].grantee='service_role';}],
  ['column grantor',state=>{state.tables[0].column_acl_semantics[0].grantor='other_grantor';}],
  ['column name',state=>{state.tables[0].column_acl_semantics[0].column='state';}],
  ['column grant option',state=>{state.tables[0].column_acl_semantics[0].grantable=true;}],
  ['function owner',state=>{state.functions[0].owner='service_role';}],
  ['security definer',state=>{state.functions[0].prosecdef=false;}],
  ['function privilege',state=>{state.functions[0].acl_semantics=[];}],
  ['policy',state=>{state.policies[0].qual='true';}],
  ['row digest',state=>{state.rows[0].sha256='b'.repeat(64);}],
  ['sequence value',state=>{state.sequences[0].last_value='10';}],
  ['role bypass flag',state=>{state.roles[0].rolbypassrls=true;}],
];
it.each(changes)('rejects an actual restored security or data change: %s',(_label,change)=>{
  const before=fixture(),after=structuredClone(before);change(after);
  expect(()=>assertRecoveryState(before,after)).toThrow();
});
it.each(['missing','null'])('fails closed when canonical table ACL is %s even on both sides',mode=>{
  const original=fixture(),{acl_semantics:_omitted,...table}=original.tables[0];
  const state={...original,tables:[mode==='null'?{...table,acl_semantics:null}:table]};
  expect(()=>assertRecoveryState(state,state)).toThrow();
});
it.each(['missing','null'])('fails closed when canonical column ACL is %s even on both sides',mode=>{
  const original=fixture(),{column_acl_semantics:_omitted,...table}=original.tables[0];
  const state={...original,tables:[mode==='null'?{...table,column_acl_semantics:null}:table]};
  expect(()=>assertRecoveryState(state,state)).toThrow();
});
it.each(['missing','null'])('fails closed when canonical function ACL is %s even on both sides',mode=>{
  const original=fixture(),{acl_semantics:_omitted,...fn}=original.functions[0];
  const state={...original,functions:[mode==='null'?{...fn,acl_semantics:null}:fn]};
  expect(()=>assertRecoveryState(state,state)).toThrow();
});
it('rejects duplicate canonical permissions and malformed grant options',()=>{
  const duplicate=fixture();duplicate.tables[0].acl_semantics.push({...duplicate.tables[0].acl_semantics[0]});
  expect(()=>assertRecoveryState(duplicate,duplicate)).toThrow();
  const malformed=fixture();const state={...malformed,tables:[{...malformed.tables[0],acl_semantics:[{...malformed.tables[0].acl_semantics[0],grantable:null}]}]};
  expect(()=>assertRecoveryState(state,state)).toThrow();
});
it('requires an explicit table owner even when both snapshots omit or null it',()=>{
  const original=fixture(),{owner:_omitted,...table}=original.tables[0];
  for(const item of [table,{...table,owner:null}]){const state={...original,tables:[item]};expect(()=>assertRecoveryState(state,state)).toThrow();}
});
it('requires an explicit function owner even when both snapshots omit or null it',()=>{
  const original=fixture(),{owner:_omitted,...fn}=original.functions[0];
  for(const item of [fn,{...fn,owner:null}]){const state={...original,functions:[item]};expect(()=>assertRecoveryState(state,state)).toThrow();}
});
