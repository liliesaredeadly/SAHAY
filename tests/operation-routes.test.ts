import {beforeEach,expect,it,vi} from 'vitest';
import {POST as review} from '../app/api/incidents/[id]/actions/route';
import {GET,POST} from '../app/api/operational/resources/route';
import {mapIncident} from '../domains/review/incident-mapper';

const {rpc,authenticated}=vi.hoisted(()=>({rpc:vi.fn(),authenticated:vi.fn()}));
vi.mock('../lib/security/http',async original=>({...await original<typeof import('../lib/security/http')>(),authenticated}));
const incident='10000000-0000-4000-8000-000000000001', need='10000000-0000-4000-8000-000000000002';
const resource='10000000-0000-4000-8000-000000000003',origin='http://localhost';
const context={params:Promise.resolve({id:incident})};
function post(path:string,body:unknown) {
  return new Request(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
}
beforeEach(()=>{vi.resetAllMocks();authenticated.mockResolvedValue({profile:{role:'operator'},db:{rpc}});});

it('passes explicit approval identifiers and the reviewed version intact, masks operator notes and rejects zero quantity',async()=>{
  const body={version:3,action:'approve_resource',changes:{resourceId:resource,needId:need,quantity:2},notes:'Contact 9876543210'};
  rpc.mockResolvedValue({data:{version:4},error:null});
  expect((await review(post('/actions',body),context)).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('review_incident',{p_incident_id:incident,p_version:3,p_action:'approve_resource',
    p_changes:body.changes,p_notes:'Contact [PHONE]'});
  expect((await review(post('/actions',{...body,changes:{...body.changes,quantity:0}}),context)).status).toBe(400);
  expect((await review(post('/actions',{...body,notes:''}),context)).status).toBe(400);
  expect(rpc).toHaveBeenCalledTimes(1);
});
it('requires a control-room role even to read matching inventory and rejects an overbooked reservation',async()=>{
  const body={mode:'create',kind:'team',name:'Water team',base:'Shelter',needDomain:'food_water',unit:'teams',capacity:2,notes:'Roster confirmed'};
  for (const role of ['citizen','field_viewer']) {
    authenticated.mockResolvedValue({profile:{role},db:{rpc}});
    expect((await GET(new Request(origin+'/api/operational/resources?incident='+incident))).status).toBe(403);
    expect((await POST(post('/api/operational/resources',body))).status).toBe(403);
  }
  expect(rpc).not.toHaveBeenCalled();
  authenticated.mockResolvedValue({profile:{role:'administrator'},db:{rpc}});
  rpc.mockResolvedValue({data:{id:resource},error:null});
  expect((await POST(post('/api/operational/resources',body))).status).toBe(201);
  rpc.mockResolvedValue({data:null,error:{message:'INSUFFICIENT_CAPACITY'}});
  const response=await review(post('/actions',{version:2,action:'approve_resource',changes:{resourceId:resource,needId:need,quantity:3},notes:'Checked roster'}),context);
  expect(response.status).toBe(409);
  expect((await response.json()).error).toMatch(/capacity/);
});
it('maps legacy status, report progress and human-approved response stages into the lifecycle',()=>{
  const row={id:incident,status:'active',verification_status:'needs_verification'};
  const source=(processing_status:string)=>[{id:resource,incident_id:incident,processing_status}];
  expect(mapIncident({...row,original_reports:source('queued')}).lifecycle).toBe('received');
  expect(mapIncident({...row,original_reports:source('processing')}).lifecycle).toBe('processing');
  expect(mapIncident({...row,original_reports:source('failed')}).lifecycle).toBe('needs_verification');
  expect(mapIncident({...row,human_edited:true,original_reports:source('processing')}).lifecycle).toBe('needs_verification');
  const verified={...row,verification_status:'confirmed'};
  expect(mapIncident(verified).lifecycle).toBe('verified');
  for (const stage of ['assigned','in_progress']) expect(mapIncident({...verified,response_stage:stage}).lifecycle).toBe(stage);
  for (const status of ['resolved','rejected']) expect(mapIncident({...verified,status}).lifecycle).toBe(status);
});
