import {beforeEach,expect,it,vi} from 'vitest';
import {z} from 'zod';
import {GET,POST} from '../app/api/system/route';
import {HttpError,jsonBody,route} from '../lib/security/http';

const {auth,rpc}=vi.hoisted(()=>({auth:vi.fn(),rpc:vi.fn()}));
vi.mock('../lib/security/http',async load=>({...await load<typeof import('../lib/security/http')>(),authenticated:auth}));
beforeEach(()=>{vi.clearAllMocks();auth.mockResolvedValue({db:{rpc},profile:{role:'operator'}});});
const jobId='e03e3845-bc48-40d3-aba9-11ece606668e';
function replay(data:unknown){
 return new Request('http://localhost/api/system',{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:JSON.stringify(data)});
}

it.each(['citizen','field_viewer'])('denies queue metrics and replay for a %s account',async role=>{
 auth.mockResolvedValue({db:{rpc},profile:{role}});
 expect((await GET()).status).toBe(403);
 expect((await POST(replay({jobId,generation:1}))).status).toBe(403);
 expect(rpc).not.toHaveBeenCalled();
});
it('rejects stale replay and only sends valid versioned commands to the queue',async()=>{
 expect((await POST(replay({jobId,generation:-1}))).status).toBe(400);
 expect(rpc).not.toHaveBeenCalled();
 rpc.mockResolvedValue({error:{message:'VERSION_CONFLICT'}});
 expect((await POST(replay({jobId,generation:2}))).status).toBe(409);
 expect(rpc).toHaveBeenCalledWith('requeue_failed_job',{p_job_id:jobId,p_generation:2});
});
it('reports a database outage with a traceable reference and no raw diagnostic data',async()=>{
 const log=vi.spyOn(console,'error').mockImplementation(()=>{});
 try{
  rpc.mockResolvedValue({error:{code:'PGRST001',message:'private diagnostic text'}});
  const response=await GET();
  expect(response.status).toBe(503);
  const body=await response.json();
  expect(log.mock.calls.map(call=>JSON.parse(call[0]))).toContainEqual(expect.objectContaining({event:'api_failure',reference:body.reference,status:503}));
  expect(JSON.stringify([body,log.mock.calls])).not.toContain('private diagnostic text');
  expect((await route(async()=>{throw new HttpError(404,'Missing.');})).status).toBe(404);
 }finally{log.mockRestore();}
});
it('bounds streamed JSON without trusting a content-length header',async()=>{
 const request=new Request('http://localhost',{method:'POST',headers:{'content-type':'application/json'},body:' '.repeat(262145)});
 await expect(jsonBody(request,z.unknown())).rejects.toMatchObject({status:413});
});
