import {beforeEach,expect,it,vi} from 'vitest';
import {POST} from '../app/api/incidents/export/route';
import {exportCsv,type ExportIncident} from '../domains/review/export';
import {REVIEW_RESPONSE_BYTES} from '../domains/review/payload';
import {NEED_DOMAINS} from '../types/domain';
const {authenticated,listExportIncidents,rpc}=vi.hoisted(()=>({authenticated:vi.fn(),listExportIncidents:vi.fn(),rpc:vi.fn()}));
vi.mock('../lib/security/http',async original=>({...await original<typeof import('../lib/security/http')>(),authenticated}));
vi.mock('../domains/review/incidents',()=>({listExportIncidents}));
const incident:ExportIncident={id:'10000000-0000-4000-8000-000000000001',title:'ह'.repeat(200),severity:'S0',status:'active',verificationStatus:'confirmed',createdAt:'2026-12-12T00:00:00.000Z',updatedAt:'2026-12-12T00:00:00.000Z',needs:NEED_DOMAINS.map(domain=>({domain,status:'RESOLUTION_PENDING'}))};
const request=()=>new Request('http://localhost/api/incidents/export',{method:'POST',headers:{origin:'http://localhost','Content-Type':'application/json'},body:'{}'});
beforeEach(()=>{vi.resetAllMocks();authenticated.mockResolvedValue({profile:{id:'operator',role:'operator'},db:{rpc}});rpc.mockResolvedValue({error:null});});
it('counts UTF-8 CSV bytes, including escaping and line endings, rather than characters',()=>{
 const source={...incident,title:'ह,"😀'};const csv=exportCsv([source]),size=Buffer.byteLength(csv);
 expect(size).toBeGreaterThan(csv.length);expect(exportCsv([source],size)).toBe(csv);
 expect(()=>exportCsv([source],size-1)).toThrow('Narrow the filters');
 expect(csv).toContain('"ह,""😀"');
});
it('fits 1,000 current-schema summary rows without loading evidence or losing Unicode',()=>{
 const csv=exportCsv(Array.from({length:1000},()=>incident));expect(Buffer.byteLength(csv)).toBeLessThan(REVIEW_RESPONSE_BYTES);expect(csv.split('\r\n')).toHaveLength(1002);expect(csv).toContain(incident.title);
});
it('rejects a legacy oversized needs summary before audit or a partial CSV response',async()=>{
 // DB domain values are constrained, but historical rows have no domain-count
 // uniqueness constraint. Do not assume the current pipeline's ten groups.
 const oversized={...incident,needs:Array.from({length:150_000},()=>({domain:'vulnerable_population' as const,status:'RESOLUTION_PENDING' as const}))};
 listExportIncidents.mockResolvedValue({incidents:[oversized],nextCursor:null});
 const response=await POST(request());expect(response.status).toBe(400);expect(await response.json()).toMatchObject({error:expect.stringContaining('Narrow the filters')});expect(rpc).not.toHaveBeenCalled();expect(response.headers.get('Content-Disposition')).toBeNull();
});
it('follows every adaptive export cursor and audits the complete accepted row count',async()=>{
 listExportIncidents.mockResolvedValueOnce({incidents:[incident],nextCursor:'after-first'}).mockResolvedValueOnce({incidents:[{...incident,id:'10000000-0000-4000-8000-000000000002'}],nextCursor:null});
 const response=await POST(request());expect(response.status).toBe(200);expect(listExportIncidents.mock.calls.map(call=>call[1])).toEqual([null,'after-first']);expect(rpc).toHaveBeenCalledWith('record_review_export',{p_scope:{},p_rows:2});expect(await response.text()).toContain('000000000002');
});
