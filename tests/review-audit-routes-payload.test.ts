import {beforeEach,expect,it,vi} from 'vitest';
import {GET as incidentAudit} from '../app/api/incidents/[id]/audit/route';
import {GET as operationalAudit} from '../app/api/operational/audit/route';
import {HttpError} from '../lib/security/http';
const {authenticated,rpc}=vi.hoisted(()=>({authenticated:vi.fn(),rpc:vi.fn()}));
vi.mock('../lib/security/http',async original=>({...await original<typeof import('../lib/security/http')>(),authenticated}));
const incident='20000000-0000-4000-8000-000000000001',resource='30000000-0000-4000-8000-000000000001',actor='40000000-0000-4000-8000-000000000001';
const at='2026-12-12T00:00:00.000Z';
const rows=(notes='Checked')=>Array.from({length:101},(_,n)=>({id:`10000000-0000-4000-8000-${String(101-n).padStart(12,'0')}`,incident_id:incident,actor_id:actor,actor_role:'operator',action:'confirm',notes:n===0?notes:'Checked',created_at:at,detail:{version:2,latitude:12.3,exact_text:'PRIVATE SOURCE'}}));
const routes=[
 {name:'incident audit',rpcName:'review_audit_page',args:{p_incident_id:incident},read:(cursor?:string)=>incidentAudit(new Request('http://localhost/api/incidents/'+incident+'/audit'+(cursor?'?cursor='+cursor:'')),{params:Promise.resolve({id:incident})})},
 {name:'operational audit',rpcName:'review_operations_audit_page',args:{p_resource_id:resource,p_scope:'resources'},read:(cursor?:string)=>operationalAudit(new Request('http://localhost/api/operational/audit?scope=resources&resource='+resource+(cursor?'&cursor='+cursor:'')))},
];
beforeEach(()=>{vi.resetAllMocks();authenticated.mockResolvedValue({db:{rpc},profile:{id:actor,role:'operator'}});rpc.mockResolvedValue({data:rows(),error:null});});
it.each(routes)('streams a >4.5 MB historical note intact with private headers on $name',async({read})=>{
 const note='😀ह'.repeat(700_000);expect(Buffer.byteLength(note)).toBeGreaterThan(4.5*1024*1024);rpc.mockResolvedValue({data:rows(note),error:null});
 const response=await read();expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('private, no-store');expect(response.headers.get('Content-Type')).toContain('application/json');expect(response.headers.get('Content-Length')).toBeNull();
 const reader=response.body!.getReader(),chunks:Uint8Array[]=[];
 for(;;){const {value,done}=await reader.read();if(done)break;expect(value.byteLength).toBeLessThanOrEqual(64*1024);chunks.push(value);}
 const page=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 expect(page.entries).toHaveLength(100);expect(page.entries[0]).toMatchObject({notes:note,actorId:actor,actorRole:'operator',createdAt:at,detail:{version:2}});expect(page.entries[0].detail).not.toHaveProperty('latitude');expect(page.entries[0].detail).not.toHaveProperty('exact_text');expect(page.nextCursor).toBeTruthy();
});
it.each(routes)('retains the exact 100-action continuation and authorized RPC scope on $name',async({read,rpcName,args})=>{
 const data=rows();rpc.mockImplementation(async(_name:string,options:{p_before_id:string|null})=>({data:options.p_before_id?data.slice(100):data,error:null}));
 const first=await(await read()).json();expect(first.entries).toHaveLength(100);const before=JSON.parse(Buffer.from(first.nextCursor,'base64url').toString('utf8'));expect(before).toEqual({id:data[99].id,created_at:at});
 const next=await(await read(first.nextCursor)).json();expect(next.entries.map((entry:{id:string})=>entry.id)).toEqual([data[100].id]);expect(next.nextCursor).toBeNull();expect(rpc).toHaveBeenLastCalledWith(rpcName,{...args,p_before_at:at,p_before_id:data[99].id,p_limit:101});
});
it.each(routes)('denies signed-out and citizen requests before reading $name',async({read})=>{
 authenticated.mockRejectedValueOnce(new HttpError(401,'Sign in to continue.'));expect((await read()).status).toBe(401);
 authenticated.mockResolvedValue({db:{rpc},profile:{id:actor,role:'citizen'}});expect((await read()).status).toBe(403);expect(rpc).not.toHaveBeenCalled();
});
it('denies field viewers access to operational audit before reading',async()=>{
 authenticated.mockResolvedValue({db:{rpc},profile:{id:actor,role:'field_viewer'}});expect((await routes[1].read()).status).toBe(403);expect(rpc).not.toHaveBeenCalled();
});
it.each(routes)('fails closed without audit entries when underlying access is denied on $name',async({read})=>{
 rpc.mockResolvedValue({data:rows('PRIVATE HISTORICAL NOTE'),error:{code:'42501',message:'permission denied'}});const response=await read();expect(response.status).toBe(403);expect(response.headers.get('Cache-Control')).toBe('private, no-store');expect(await response.text()).not.toContain('PRIVATE HISTORICAL NOTE');
});
