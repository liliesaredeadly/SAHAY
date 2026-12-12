import {beforeEach,expect,it,vi} from 'vitest';
import {POST} from '../app/api/reports/bulk/route';
import {MAX_BULK_BODY_BYTES,serializeBulkRequest} from '../domains/reporting/bulk-payload';

const {authenticated,rpc}=vi.hoisted(()=>({authenticated:vi.fn(),rpc:vi.fn()}));
vi.mock('../lib/security/http',async original=>({...await original<typeof import('../lib/security/http')>(),authenticated}));
const origin='http://localhost';
function request(body:string,headers:Record<string,string>={}){return new Request(origin+'/api/reports/bulk',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body});}
beforeEach(()=>{vi.resetAllMocks();authenticated.mockResolvedValue({profile:{role:'operator'},db:{rpc}});rpc.mockResolvedValue({data:{accepted:[],errors:[]},error:null});});

it('preflights the actual serialized UTF-8 envelope at the inclusive boundary',()=>{
 const input={messages:Array.from({length:100},()=> '\u0001'.repeat(6666)),region:'WB' as const,regionalLanguage:'bn' as const};
 input.messages[0]+='a'.repeat(MAX_BULK_BODY_BYTES-Buffer.byteLength(JSON.stringify(input)));
 const body=serializeBulkRequest(input);
 expect(Buffer.byteLength(body)).toBe(MAX_BULK_BODY_BYTES);
 expect(JSON.parse(body)).toEqual(input);
 input.messages[0]+='ह';
 expect(()=>serializeBulkRequest(input)).toThrow(/submit a smaller batch.*draft is preserved/i);
});

it('rejects a valid escaped batch over 4,000,000 bytes before any database admission',async()=>{
 const body=JSON.stringify({messages:Array.from({length:100},()=> '\u0001'.repeat(7000))});
 expect(Buffer.byteLength(body)).toBeGreaterThan(4_000_000);
 const response=await POST(request(body));
 expect(response.status).toBe(413);
 expect(await response.json()).toMatchObject({error:expect.stringMatching(/submit a smaller batch.*draft is preserved/i)});
 expect(rpc).not.toHaveBeenCalled();
});

it('uses the same conservative cap for a declared oversized body',async()=>{
 const response=await POST(request('{"messages":["Synthetic source"]}',{'Content-Length':'4000001'}));
 expect(response.status).toBe(413);
 expect(rpc).not.toHaveBeenCalled();
});

it('still admits all 100 valid reports at the inclusive byte boundary',async()=>{
 const json=JSON.stringify({messages:Array.from({length:100},()=> '\u0001'.repeat(6666))});
 const body=json+' '.repeat(4_000_000-Buffer.byteLength(json));
 expect(Buffer.byteLength(body)).toBe(4_000_000);
 expect((await POST(request(body))).status).toBe(202);
 expect(rpc).toHaveBeenCalledOnce();
 expect(rpc.mock.calls[0][1].p_reports).toHaveLength(100);
});
