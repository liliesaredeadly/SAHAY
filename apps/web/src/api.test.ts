import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError, reviewReport, submitText } from './api';
afterEach(()=>vi.unstubAllGlobals());
it('uses same-origin credentials and sends the assessment version to the server',async()=>{
 let sent:RequestInit|undefined;
 vi.stubGlobal('fetch',async (_url:string,init:RequestInit)=>{sent=init;return new Response(JSON.stringify({report:{id:'r-1',version:9}}),{status:200});});
 const result=await reviewReport('r-1',{action:'save',version:8,saved:true});
 expect(sent?.credentials).toBe('same-origin');
 expect(JSON.parse(sent?.body as string)).toEqual({action:'save',version:8,saved:true});
 expect(result.version).toBe(9);
});
it('preserves a server conflict as a typed error so the UI can refresh safely',async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify({error:{code:'VERSION_CONFLICT',message:'Report has changed'}}),{status:409}));
 await expect(api('/reports/r-1')).rejects.toMatchObject({status:409,code:'VERSION_CONFLICT',message:'Report has changed'} satisfies Partial<ApiError>);
});
it('returns the durable server intake instead of inventing an assessment',async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify({report:{id:'persisted-1',priority:'unassessed',extraction:null}}),{status:202}));
 expect(await submitText({message:'A synthetic message'})).toEqual({id:'persisted-1',priority:'unassessed',extraction:null});
});
