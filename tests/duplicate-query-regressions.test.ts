import {afterEach,expect,it,vi} from 'vitest';
import {processJob} from '../services/process-job';
afterEach(()=>vi.unstubAllEnvs());
it('finds a compatible source after100 nonmatches and uses the immutable receipt window for delayed work',async()=>{
 vi.stubEnv('AI_MAX_CALLS','25');
 const created='2026-12-07T08:00:00.000Z',text='Flood at Ward 4 school. People trapped with water rising.',id=crypto.randomUUID(),reportId=crypto.randomUUID(),match=crypto.randomUUID();
 const evidence=[{field:'reportedLocation',quote:'Ward 4 school',source:'text',atSeconds:null,confidence:null},{field:'urgency',quote:'People trapped with water rising.',source:'text',atSeconds:null,confidence:null}];
 const rows=Array.from({length:101},(_,index)=>{
  const candidateId=index===100?match:crypto.randomUUID(),location=index===100?'Ward 4 school':'Other school gate '+index;
  const message=index===100?text:'Flood at '+location+'. People trapped with water rising.';
  return {id:candidateId,created_at:created,status:'active',verification_status:'needs_verification',reported_location:location,disaster_domain:'flood',evidence:[{field:'urgency',quote:'People trapped with water rising.',source:'text',atSeconds:null}],original_reports:[{id:crypto.randomUUID(),incident_id:candidateId,original_text:message,reported_location:location,created_at:created,channel:'web',media_assets:[]}]};
 });
 const bounds:Record<string,string>={},pages:number[]=[];
 const query:any={select:()=>query,eq:()=>query,gte:(_field:string,value:string)=>{bounds.from=value;return query;},lte:(_field:string,value:string)=>{bounds.to=value;return query;},order:()=>query,limit:async(n:number)=>({data:rows.slice(0,n),error:null}),range:async(from:number,to:number)=>{pages.push(from);return {data:rows.slice(from,to+1),error:null};}};
 const rpc=vi.fn(async(name:string,_args?:Record<string,unknown>)=>({data:name==='heartbeat_processing_job'?true:{applied:true},error:null}));
 const provider={name:'fixture',model:'fixture',configured:true,supportsVideo:false,generate:async(input:{system:string})=>({model:'fixture',latencyMs:0,data:input.system.startsWith('Translate')?{en:text,hi:'बाढ़।'}:{languages:['en'],reportedLocation:'Ward 4 school',affectedPeople:null,peopleText:null,injuries:null,confidence:null,evidence,needs:[],observations:[]}})};
 await processJob({rpc,from:()=>query} as never,{id:crypto.randomUUID(),report_id:reportId,attempts:1,worker_id:'fixture',report:{id:reportId,incident_id:id,created_at:created,original_text:text,reported_location:'Ward 4 school'},media:[]},provider);
 const saved=rpc.mock.calls.find(([name])=>name==='finish_processing_job')?.[1]?.p_result as any;
 expect(saved.duplicate_candidate_ids).toEqual([match]);
 expect(bounds).toEqual({from:'2026-12-07T07:30:00.000Z',to:'2026-12-07T08:30:00.000Z'});expect(pages.length).toBeGreaterThan(1);
});
