import {beforeEach,expect,it,vi} from 'vitest';
import {POST as exportQueue} from '../app/api/incidents/export/route';
import {POST as policy} from '../app/api/incidents/policy/route';
const {authenticated,listIncidents,rpc}=vi.hoisted(()=>({authenticated:vi.fn(),listIncidents:vi.fn(),rpc:vi.fn()}));
vi.mock('../lib/security/http',async original=>({...await original<typeof import('../lib/security/http')>(),authenticated}));
vi.mock('../domains/review/incidents',()=>({listExportIncidents:listIncidents}));
function post(path:string,body:unknown){return new Request('http://localhost'+path,{method:'POST',headers:{origin:'http://localhost','Content-Type':'application/json'},body:JSON.stringify(body)});}
beforeEach(()=>{vi.resetAllMocks();authenticated.mockResolvedValue({profile:{id:'operator',role:'operator'},db:{rpc}});rpc.mockResolvedValue({data:{},error:null});});
it('denies citizen and field-viewer exports and operator policy changes before querying data',async()=>{
 for(const role of ['citizen','field_viewer']){authenticated.mockResolvedValue({profile:{role},db:{rpc}});expect((await exportQueue(post('/api/incidents/export',{}))).status).toBe(403);}
 authenticated.mockResolvedValue({profile:{role:'operator'},db:{rpc}});expect((await policy(post('/api/incidents/policy',{thresholds:{S0:10},notes:'Checked rota'}))).status).toBe(403);expect(listIncidents).not.toHaveBeenCalled();expect(rpc).not.toHaveBeenCalled();
});
it('rejects an oversized export rather than returning silently truncated data',async()=>{
 listIncidents.mockResolvedValue({incidents:Array.from({length:100},(_,i)=>({id:String(i)})),nextCursor:'next'});
 const response=await exportQueue(post('/api/incidents/export',{status:'active'}));expect(response.status).toBe(400);expect(listIncidents).toHaveBeenCalledTimes(10);expect(rpc).not.toHaveBeenCalled();
});
it('records the scoped export before returning a private CSV and fails closed when auditing fails',async()=>{
 listIncidents.mockResolvedValue({incidents:[],nextCursor:null});
 const response=await exportQueue(post('/api/incidents/export',{status:'resolved',need:'medical'}));expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('private, no-store');expect(response.headers.get('Content-Type')).toContain('text/csv');expect(rpc).toHaveBeenCalledWith('record_review_export',{p_scope:{status:'resolved',need:'medical'},p_rows:0});
 rpc.mockResolvedValue({data:null,error:{message:'database unavailable'}});expect((await exportQueue(post('/api/incidents/export',{}))).status).toBe(503);
});
