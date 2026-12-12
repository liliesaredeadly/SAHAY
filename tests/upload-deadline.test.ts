import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {uploadAttachment} from '../domains/media/uploads';
const fixture=vi.hoisted(()=>({uploads:[] as any[],calls:[] as string[],getSession:vi.fn()}));
vi.mock('../lib/supabase/browser',()=>({createClient:()=>({auth:{getSession:fixture.getSession}})}));
vi.mock('../lib/supabase/env',()=>({publicSupabaseEnv:()=>({url:'https://storage.invalid',key:'synthetic-public-key'})}));
vi.mock('tus-js-client',()=>({Upload:class{options:any;file:any;start=vi.fn();resumeFromPreviousUpload=vi.fn();abort=vi.fn().mockResolvedValue(undefined);findPreviousUploads=vi.fn().mockResolvedValue([{uploadUrl:'https://storage.invalid/resume'}]);constructor(file:any,options:any){this.file=file;this.options=options;fixture.uploads.push(this);}}}));
beforeEach(()=>{vi.useFakeTimers();fixture.uploads=[];fixture.calls=[];fixture.getSession.mockResolvedValue({data:{session:{user:{id:'owner'},access_token:'synthetic-token'}},error:null});vi.stubGlobal('fetch',async(path:string)=>{fixture.calls.push(path);return Response.json({id:'asset',storage_path:'owner/asset'});});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const file=()=>new File(['synthetic image'],'photo.jpg',{type:'image/jpeg'});
it('settles a stalled resumable transfer by 180 seconds without terminating the upload or deleting its durable registration',async()=>{
 const saved=file();const work=uploadAttachment(saved,'10000000-0000-4000-8000-000000000001',undefined,undefined,{owner:'owner',key:'10000000-0000-4000-8000-000000000002'});let failure:unknown;void work.catch(error=>{failure=error;});
 await vi.advanceTimersByTimeAsync(100);expect(fixture.uploads[0].start).toHaveBeenCalledOnce();await vi.advanceTimersByTimeAsync(179899);expect(failure).toBeUndefined();await vi.advanceTimersByTimeAsync(1);expect(failure).toMatchObject({code:'UPLOAD_TIMEOUT'});
 expect(fixture.uploads[0].abort).toHaveBeenCalledWith(false);expect(saved.size).toBe(15);expect(fixture.calls).toEqual(['/api/media']);
 fixture.uploads[0].options.onSuccess();await Promise.resolve();expect(fixture.calls).toEqual(['/api/media']);
});
it('applies the overall deadline before transfer starts and cannot start from a late auth reply',async()=>{
 let finish!:(value:unknown)=>void;fixture.getSession.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));let failure:unknown;
 void uploadAttachment(file(),'10000000-0000-4000-8000-000000000001',undefined,undefined,{owner:'owner',key:'10000000-0000-4000-8000-000000000002'}).catch(error=>{failure=error;});
 await vi.advanceTimersByTimeAsync(180000);expect(failure).toMatchObject({code:'UPLOAD_TIMEOUT'});expect(fixture.uploads).toHaveLength(0);finish({data:{session:{user:{id:'owner'},access_token:'synthetic-token'}},error:null});await vi.advanceTimersByTimeAsync(1);expect(fixture.uploads).toHaveLength(0);expect(fixture.calls).toEqual(['/api/media']);
});
it('settles caller cancellation even when transport abort acknowledgement never arrives',async()=>{
 const caller=new AbortController(),work=uploadAttachment(file(),'10000000-0000-4000-8000-000000000001',undefined,caller.signal,{owner:'owner',key:'10000000-0000-4000-8000-000000000002'});let failure:unknown;void work.catch(error=>{failure=error;});
 await vi.advanceTimersByTimeAsync(100);fixture.uploads[0].abort.mockReturnValue(new Promise(()=>{}));caller.abort();await vi.advanceTimersByTimeAsync(1);expect(failure).toMatchObject({name:'AbortError'});expect(fixture.calls).toEqual(['/api/media']);
});
