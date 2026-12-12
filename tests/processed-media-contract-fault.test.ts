import {expect,it,vi} from 'vitest';import {mkdtemp,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {processJob} from '../services/process-job';import {processAttachment} from '../domains/media/processing';
vi.mock('../domains/media/processing',async original=>({...await original<typeof import('../domains/media/processing')>(),processAttachment:vi.fn()}));
it('rejects a deterministic processed-media CHECK failure without futile retries or using rejected frames',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sahay-contract-fault-')),path=join(directory,'processed.mp4');await writeFile(path,'clip');
 const owner=crypto.randomUUID(),report=crypto.randomUUID(),media=crypto.randomUUID();
 vi.mocked(processAttachment).mockResolvedValue({path,mime:'video/mp4',bytes:4,durationSeconds:31,frames:[{dataUrl:'data:image/jpeg;base64,AAAA',atSeconds:1}],audioPath:null});
 const rpc=vi.fn(async(name:string,args?:Record<string,unknown>)=>({data:name==='heartbeat_processing_job'||name==='update_processed_media'?true:{applied:true},error:name==='update_processed_media'&&args?.p_processed_path?{code:'23514',message:'Synthetic CHECK violation'}:null}));
 const remove=vi.fn(async(_paths:string[])=>({error:null}));
 const db={rpc,from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null})})})}),storage:{from:()=>({download:async()=>({data:new Blob(['clip']),error:null}),upload:async()=>({error:null}),remove})}};
 try{
  await processJob(db as never,{id:crypto.randomUUID(),report_id:report,attempts:1,worker_id:'fixture',report:{created_by:owner,original_text:'Help'},media:[{id:media,report_id:report,created_by:owner,status:'processing',kind:'video',mime:'video/mp4',bytes:4,storage_path:`${owner}/${report}/${media}/source`}]},{name:'fixture',model:'fixture',configured:false,supportsVideo:false,generate:async()=>{throw Error('No provider calls');}});
  expect(rpc.mock.calls.some(([name])=>name==='retry_processing_job')).toBe(false);
  expect(rpc).toHaveBeenCalledWith('update_processed_media',expect.objectContaining({p_processed_path:null,p_duration_seconds:null,p_error:expect.any(String)}));
  expect(rpc).toHaveBeenCalledWith('finish_processing_job',expect.objectContaining({p_result:expect.objectContaining({evidence:[],flags:expect.arrayContaining(['media_requires_review'])})}));
  expect(remove.mock.calls[0][0]).not.toContain(`${owner}/${report}/${media}/source`);
 }finally{vi.mocked(processAttachment).mockReset();await rm(directory,{recursive:true,force:true});}
});
