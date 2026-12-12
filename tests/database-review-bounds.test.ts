import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import {afterAll,beforeAll,expect,it} from 'vitest';
const db=new PGlite(),operator='10000000-0000-4000-8000-000000000001',incident='20000000-0000-4000-8000-000000000001';
let legacyState:unknown;
async function resourcePlanState(){return (await db.query("SELECT pg_get_functiondef(oid) AS definition,prosecdef,proowner::regrole::text AS owner,proacl::text AS acl FROM pg_proc WHERE oid='public.incident_resource_plan(uuid)'::regprocedure")).rows[0];}
beforeAll(async()=>{await db.exec(await readFile('tests/fixtures/supabase-bootstrap.sql','utf8'));for(const file of (await readdir('supabase/migrations')).filter(f=>f.endsWith('.sql')).sort()){
 if(file.endsWith('_approved_review_queue_reliability.sql'))legacyState=await resourcePlanState();
 await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
}await db.query('INSERT INTO auth.users(id) VALUES($1)',[operator]);await db.query("UPDATE public.profiles SET role='operator' WHERE id=$1",[operator]);await db.query('INSERT INTO public.incidents(id,created_by) VALUES($1,$2)',[incident,operator]);await db.query("INSERT INTO public.humanitarian_needs(incident_id,domain,title) VALUES($1,'medical','Medical support')",[incident]);
 await db.query("INSERT INTO public.incidents(id,created_by,canonical_incident_id) SELECT ('30000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,$1,$2 FROM generate_series(1,12) n",[operator,incident]);
 await db.query("INSERT INTO public.original_reports(incident_id,created_by,original_text,channel) VALUES('30000000-0000-4000-8000-000000000006',$1,'Unique sixth linked source needle','web')",[operator]);
 await db.query("INSERT INTO public.incident_audit_logs(incident_id,actor_id,actor_role,action,created_at) SELECT ('30000000-0000-4000-8000-'||lpad((1+n%12)::text,12,'0'))::uuid,$1,'operator','confirm','2026-12-12'::timestamptz+n*interval '1 second' FROM generate_series(1,205) n",[operator]);
 await db.query("INSERT INTO public.response_resources(kind,name,need_domain,base,unit,capacity,checked_by) SELECT 'team','Team '||lpad(n::text,3,'0'),'medical','Depot','teams',2,$1 FROM generate_series(1,205) n",[operator]);await db.exec('SET ROLE authenticated');await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[operator]);
});
afterAll(()=>db.close());
it('advertises additional linked sources instead of silently dropping accepted evidence',async()=>{
 const heads=await db.query<any>('SELECT * FROM public.review_linked_source_heads(ARRAY[$1]::uuid[])',[incident]);expect(heads.rows[0].source_ids).toHaveLength(5);expect(heads.rows[0].has_more).toBe(true);
 const page=await db.query<any>('SELECT id FROM public.review_linked_source_page($1,$2,21)',[incident,heads.rows[0].source_ids.at(-1)]);expect(page.rows).toHaveLength(7);expect(page.rows.at(-1).id).toBe('30000000-0000-4000-8000-000000000012');
});
it('pages the entire audit group without building an unbounded list of linked IDs',async()=>{
 const first=await db.query<any>('SELECT * FROM public.review_audit_page($1,NULL,NULL,101)',[incident]);expect(first.rows).toHaveLength(101);const last=first.rows[99];
 const next=await db.query<any>('SELECT * FROM public.review_audit_page($1,$2,$3,101)',[incident,last.created_at,last.id]);expect(next.rows).toHaveLength(101);expect(next.rows[0].id).toBe(first.rows[100].id);
});
it('bounds matching inventory pages and makes the remainder reachable',async()=>{
 const first=(await db.query<any>('SELECT public.incident_resource_page($1,0) AS plan',[incident])).rows[0].plan;expect(first.resources).toHaveLength(50);expect(first.hasMore).toBe(true);
 const last=(await db.query<any>('SELECT public.incident_resource_page($1,4) AS plan',[incident])).rows[0].plan;expect(last.resources).toHaveLength(5);expect(last.hasMore).toBe(false);expect(last.resources.at(-1).name).toBe('Team 205');
});
it('keeps the legacy resource plan complete with its original definition, owner, ACL and return shape',async()=>{
 expect(legacyState).toBeDefined();expect(await resourcePlanState()).toEqual(legacyState);
 const legacy=(await db.query<any>('SELECT public.incident_resource_plan($1) AS plan',[incident])).rows[0].plan;
 expect(Object.keys(legacy).sort()).toEqual(['reservations','resources']);expect(legacy.resources).toHaveLength(205);expect(legacy.resources.at(-1).name).toBe('Team 205');expect(legacy.reservations).toEqual([]);
 const pages:Array<{id:string}>=[];for(let page=0;page<5;page++)pages.push(...(await db.query<any>('SELECT public.incident_resource_page($1,$2) AS plan',[incident,page])).rows[0].plan.resources);
 expect(pages.map(resource=>resource.id)).toEqual(legacy.resources.map((resource:{id:string})=>resource.id));
});

it('finds a canonical incident by text only present beyond its five hydrated source heads',async()=>{
 expect((await db.query<any>("SELECT id FROM public.review_queue_ids('{\"q\":\"sixth linked source needle\"}',NULL,100)")).rows).toEqual([{id:incident}]);
});
it('makes recorded capacity and settings actions available in bounded operator audit pages',async()=>{
 const resource=(await db.query<any>('SELECT id FROM public.response_resources ORDER BY name LIMIT 1')).rows[0].id;
 await db.query("SELECT public.record_resource_capacity($1,1,NULL,4,'Physical stock checked')",[resource]);
 const page=await db.query<any>("SELECT * FROM public.review_operations_audit_page($1,'resources',NULL,NULL,101)",[resource]);expect(page.rows).toHaveLength(1);expect(page.rows[0].detail).toMatchObject({previous_capacity:2,capacity:4});
 await db.query("SELECT public.record_review_export('{\"status\":\"active\"}',1)");
 expect((await db.query("SELECT * FROM public.review_operations_audit_page(NULL,'settings',NULL,NULL,101)")).rows).toHaveLength(1);
 await expect(db.query("SELECT * FROM public.review_operations_audit_page(NULL,'arbitrary',NULL,NULL,101)")).rejects.toThrow(/INVALID_AUDIT_QUERY/);
});
