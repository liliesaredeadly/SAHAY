import {expect,it} from 'vitest';
import {auditEntries} from '../domains/review/incidents';
it('returns a stable cursor after 100 actions and exposes only safe detail fields',async()=>{
 const rows=Array.from({length:101},(_,n)=>({id:`10000000-0000-4000-8000-${String(101-n).padStart(12,'0')}`,incident_id:'20000000-0000-4000-8000-000000000001',actor_id:null,actor_role:'operator',action:'confirm',notes:'Checked',detail:{version:2,capacity:5,exact_text:'PRIVATE',latitude:12.3},created_at:'2026-12-12T00:00:00+00:00'}));
 let continuation='';
 const db={rpc:async(name:string,args:any)=>{expect(name).toBe('review_audit_page');expect(args.p_limit).toBe(101);continuation=args.p_before_id??'';return {data:continuation?rows.slice(100):rows,error:null};}};
 const page=await auditEntries(db as any,rows[0].incident_id);expect(page.entries).toHaveLength(100);expect(page.entries[0].detail).toEqual({version:2,capacity:5});expect(page.nextCursor).toBeTruthy();
 const next=await auditEntries(db as any,rows[0].incident_id,page.nextCursor);expect(next.entries.map(e=>e.id)).toEqual(['10000000-0000-4000-8000-000000000001']);expect(next.nextCursor).toBeNull();expect(continuation).toBe('10000000-0000-4000-8000-000000000002');
 await expect(auditEntries(db as any,rows[0].incident_id,'bad cursor')).rejects.toThrow('Invalid audit cursor');
});
it('preserves nullable trusted state snapshots while rejecting free text, GPS and malformed metadata',async()=>{
 const detail={previous_status:'active',status:'resolved',previous_verification_status:'needs_verification',verification_status:'confirmed',previous_severity:null,severity:'S2',previous_affected_people:null,affected_people:14,previous_version:4,version:5,changed_fields:['status','verification_status','severity','affected_people'],original_text:'PRIVATE SOURCE',reported_location:'PRIVATE PLACE',latitude:21.1,longitude:88.2,changes:{title:'PRIVATE TITLE'}};
 const row={id:'10000000-0000-4000-8000-000000000002',incident_id:'20000000-0000-4000-8000-000000000001',actor_id:'10000000-0000-4000-8000-000000000003',actor_role:'operator',action:'incident_state_changed',notes:null,detail,created_at:'2026-12-12T00:00:00Z'};
 const needDetail={previous_status:'OPEN',status:'IN_PROGRESS',previous_urgency:null,urgency:'U1',need_id:'10000000-0000-4000-8000-000000000001',need_domain:'rescue_evacuation',previous_version:2,version:3,changed_fields:['status','urgency']};
 const db={rpc:async()=>({data:[row,{...row,action:'need_state_changed',detail:needDetail}],error:null})};const page=await auditEntries(db as any,row.incident_id);
 expect(page.entries[0].detail).toEqual({previous_status:'active',status:'resolved',previous_verification_status:'needs_verification',verification_status:'confirmed',previous_severity:null,severity:'S2',previous_affected_people:null,affected_people:14,previous_version:4,version:5,changed_fields:['status','verification_status','severity','affected_people']});
 expect(page.entries[1].detail).toEqual(needDetail);
 for(const invalid of [{previous_status:'Call 9876543210',status:'2026-12-12'},{previous_verification_status:'verified',verification_status:3},{previous_severity:'S5',severity:{}},{previous_urgency:'S0',urgency:'U9'},{previous_affected_people:-1,affected_people:1.5},{previous_version:0,version:2147483648},{need_domain:'private citizen text',need_id:'invalid'},{changed_fields:['status','PRIVATE SOURCE']},{changed_fields:Array(100).fill('status')},JSON.parse('{"constructor":"PRIVATE SOURCE","__proto__":"PRIVATE SOURCE"}')]){
  const malformed={rpc:async()=>({data:[{...row,detail:invalid}],error:null})};expect((await auditEntries(malformed as any,row.incident_id)).entries[0].detail).toEqual({});
 }
});
