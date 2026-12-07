// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach,expect,it,vi } from 'vitest';
import { act,cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import type { AppStatus, Report } from '../../../packages/core/src/types';
import App from './App';
const report:Report={id:'report-1',createdAt:'2026-12-07T10:00:00Z',updatedAt:'2026-12-07T10:00:00Z',version:7,message:'School roof. Six people need a boat.',sourceType:'text',reportedLocation:'Haroa school',priority:'critical',reason:'Reported entrapment',confidence:.9,processingStatus:'ready',processingError:null,verificationStatus:'needs_verification',flags:[],extraction:{languages:['en'],location:'Haroa school',people:6,peopleText:'Six',injuries:null,resources:['Boat'],urgency:'critical',confidence:.9,reason:'Reported entrapment',evidence:[{field:'people',quote:'Six people'}],observations:[]},assessment:null,suggestions:[],trace:[],model:'test-provider',saved:false,note:null,rejectionReason:null,media:null,verifiedLocation:null,duplicateCandidateIds:[],groupId:null};
const status:AppStatus={ai:{configured:false,provider:'meta',model:'muse-spark-1.3',supportsVideo:true},storage:'local',database:'sqlite',queue:'database',prototype:true,maxVideoBytes:25*1024*1024,maxVideoSeconds:30};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('establishes the private session before opening reports or event streams',async()=>{
 let acceptStatus:(value:Response)=>void=()=>{};
 const requested:string[]=[];
 vi.stubGlobal('fetch',async(path:string)=>{
  requested.push(path);
  if(path==='/api/status')return new Promise<Response>(resolve=>{acceptStatus=resolve;});
  return new Response(JSON.stringify({reports:[],nextCursor:null,total:0,revision:0,counts:{critical:0,high:0,medium:0,low:0,unassessed:0,needsVerification:0,video:0}}));
 });
 render(<App/>);
 expect(requested).toEqual(['/api/status']);
 await act(async()=>{acceptStatus(new Response(JSON.stringify(status)));});
 await screen.findByText('A little quiet, for now.');
 expect(requested.some(path=>path.startsWith('/api/reports?'))).toBe(true);
});
it('refreshes a conflicted report and requires the operator to review the latest version',async()=>{
 let latest=report;
 vi.stubGlobal('fetch',async(path:string,init?:RequestInit)=>{
  if(path==='/api/status')return new Response(JSON.stringify(status));
  if(path==='/api/reports/report-1/actions') {latest={...report,version:8,note:'Another review was recorded'}; return new Response(JSON.stringify({error:{code:'VERSION_CONFLICT',message:'Report changed'}}),{status:409});}
  if(path==='/api/reports/report-1')return new Response(JSON.stringify({report:latest}));
  if(path.startsWith('/api/reports?'))return new Response(JSON.stringify({reports:[latest],nextCursor:null,total:1,revision:1,counts:{critical:1,high:0,medium:0,low:0,unassessed:0,needsVerification:1,video:0}}));
  throw new Error(`Unexpected API request ${path} ${init?.method??'GET'}`);
 });
 await act(async () => { render(<App/>); });
 await screen.findAllByText('School roof. Six people need a boat.');
 fireEvent.click(screen.getByRole('button',{name:'Save report'}));
 expect(await screen.findByRole('status')).toHaveTextContent('changed');
 await waitFor(()=>expect(screen.getAllByText(/Another review was recorded/).length).toBeGreaterThan(0));
});
it('keeps a manually assessed intake selected when a background refresh moves it out of intake',async()=>{
 let latest:Report={...report,priority:'unassessed',extraction:null,version:1,processingStatus:'failed'};
 let refresh:()=>void=()=>{};
 class Events {addEventListener(_name:string,callback:()=>void){refresh=callback;}close(){}}
 vi.stubGlobal('EventSource',Events);
 vi.stubGlobal('fetch',async(path:string,init?:RequestInit)=>{
  if(path==='/api/status')return new Response(JSON.stringify(status));
  if(path==='/api/reports/report-1/actions'){const action=JSON.parse(init?.body as string);latest={...latest,version:2,priority:'high',assessment:action.assessment};return new Response(JSON.stringify({report:latest}));}
  if(path==='/api/reports/report-1')return new Response(JSON.stringify({report:latest}));
  if(path.startsWith('/api/reports?'))return new Response(JSON.stringify({reports:latest.priority==='unassessed'?[latest]:[],nextCursor:null,total:1,revision:latest.version,counts:{critical:0,high:latest.priority==='high'?1:0,medium:0,low:0,unassessed:latest.priority==='unassessed'?1:0,needsVerification:1,video:0}}));
  throw new Error(`Unexpected API request ${path}`);
 });
 await act(async () => { render(<App/>); });
 await screen.findByRole('button',{name:/1 unassessed report/});
 fireEvent.click(screen.getByRole('button',{name:/Intake$/}));
 await screen.findByRole('button',{name:'Edit assessment'});
 fireEvent.click(screen.getByRole('button',{name:'Edit assessment'}));
 fireEvent.change(screen.getByLabelText('Assessment priority'),{target:{value:'high'}});
 fireEvent.change(screen.getByLabelText('Assessment reason'),{target:{value:'Reviewed the source'}});
 fireEvent.click(screen.getByRole('button',{name:'Save assessment'}));
 await screen.findByRole('region',{name:'Operator assessment'});
 await act(async()=>{refresh();});
 expect(screen.getByRole('button',{name:'Confirm triage'})).toBeEnabled();
});
