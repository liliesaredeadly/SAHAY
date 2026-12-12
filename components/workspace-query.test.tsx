// @vitest-environment jsdom
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import type {ReactNode} from 'react';
import {demoIncidents,demoProfile} from '../lib/demo';
import {WorkspaceProvider,useWorkspace} from './workspace-provider';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('revalidates an older loaded row when it is absent from the first page',async()=>{
 const first={...demoIncidents[0],id:'10000000-0000-4000-8000-000000000001'},older={...demoIncidents[1],id:'10000000-0000-4000-8000-000000000002',version:1};let changed=false;
 vi.stubGlobal('fetch',async(path:string)=>{
  if(path==='/api/config')return Response.json({});
  const rows=path.includes('ids=')?[{...older,version:2,title:'Updated on page two'}]:path.includes('cursor=')?[older]:[first];
  return Response.json({incidents:rows,profile:demoProfile,stats:null,nextCursor:path.includes('cursor=')?null:'next'});
 });
 const {result}=renderHook(useWorkspace,{wrapper:({children}:{children:ReactNode})=><WorkspaceProvider profile={demoProfile}>{children}</WorkspaceProvider>});
 await waitFor(()=>expect(result.current.loading).toBe(false));await act(()=>result.current.loadOlder());await act(()=>result.current.reload());
 expect(result.current.incidents.find(i=>i.id===older.id)).toMatchObject({version:2,title:'Updated on page two'});
});
it('does not roll a newer reviewed incident back when an earlier filtered read arrives late',async()=>{
 const incident={...demoIncidents[0],id:'10000000-0000-4000-8000-000000000001',version:1};let finish!:(response:Response)=>void;
 vi.stubGlobal('fetch',async(path:string)=>{if(path==='/api/config')return Response.json({});if(path.includes('filter=critical'))return new Promise<Response>(resolve=>{finish=resolve;});if(path.endsWith('/'+incident.id))return Response.json({incident:{...incident,version:2,title:'Human correction'}});return Response.json({incidents:[incident],profile:demoProfile,stats:null,nextCursor:null});});
 const {result}=renderHook(useWorkspace,{wrapper:({children}:{children:ReactNode})=><WorkspaceProvider profile={demoProfile}>{children}</WorkspaceProvider>});
 await waitFor(()=>expect(result.current.loading).toBe(false));let filtering!:Promise<void>;act(()=>{filtering=result.current.loadFilter('critical');});
 await act(()=>result.current.loadIncident(incident.id));await act(async()=>{finish(Response.json({incidents:[incident],profile:demoProfile,stats:null,nextCursor:null}));await filtering;});
 expect(result.current.incidents[0]).toMatchObject({version:2,title:'Human correction'});
});
it('removes a loaded row when scoped revalidation says it no longer matches',async()=>{
 const first={...demoIncidents[0],id:'10000000-0000-4000-8000-000000000001'},older={...demoIncidents[1],id:'10000000-0000-4000-8000-000000000002'};
 const paths:string[]=[];vi.stubGlobal('fetch',async(path:string)=>{paths.push(path);if(path==='/api/config')return Response.json({});return Response.json({incidents:path.includes('ids=')?[]:path.includes('cursor=')?[older]:[first],profile:demoProfile,stats:null,nextCursor:path.includes('cursor=')?null:'next'});});
 const {result}=renderHook(useWorkspace,{wrapper:({children}:{children:ReactNode})=><WorkspaceProvider profile={demoProfile}>{children}</WorkspaceProvider>});
 await waitFor(()=>expect(result.current.loading).toBe(false));await act(()=>result.current.loadQuery({status:'active'}));await act(()=>result.current.loadOlder());await act(()=>result.current.reload());
 expect(result.current.incidents.map(i=>i.id)).toEqual([first.id]);expect(paths.find(path=>path.includes('ids='))).toContain('status=active');
});
