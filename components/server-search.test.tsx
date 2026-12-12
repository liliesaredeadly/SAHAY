// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {demoIncidents,demoProfile} from '../lib/demo';
import {Dashboard} from './dashboard';
import {ResolvedHistory} from './history';
const fixture=vi.hoisted(()=>({value:{} as any}));
vi.mock('./workspace-provider',()=>({useWorkspace:()=>fixture.value}));
vi.mock('./queue-controls',()=>({QueueControls:()=>null}));
afterEach(cleanup);
function workspace(status:'active'|'resolved'){
 const incident={...demoIncidents[0],status,reports:Array.from({length:5},(_,n)=>({...demoIncidents[0].reports[0],id:'head-'+n,originalText:'Unmatched source head'}))};
 fixture.value={profile:demoProfile,incidents:[incident],queryIds:[incident.id],pending:[],demo:false,loading:false,error:null,busy:false,stats:null,nextCursor:null,loadQuery:vi.fn().mockResolvedValue(undefined),watchIncident:vi.fn(),notify:vi.fn(),loadIncident:vi.fn(),getAuditPage:vi.fn(),loadFilter:vi.fn()};return incident;
}
it('retains a live server match from a sixth linked source absent from the five hydrated heads',async()=>{
 const incident=workspace('active');render(<Dashboard/>);fireEvent.change(screen.getByRole('searchbox',{name:'Search incidents'}),{target:{value:'match in source six'}});
 await waitFor(()=>expect(fixture.value.loadQuery).toHaveBeenCalledWith(expect.objectContaining({q:'match in source six'})));
 expect(screen.getAllByText(incident.title).length).toBeGreaterThan(0);
});
it('retains archived server matches even when the matched source is on a later source page',async()=>{
 const incident=workspace('resolved');render(<ResolvedHistory/>);fireEvent.change(screen.getByRole('searchbox',{name:'Search history'}),{target:{value:'match in source six'}});
 await waitFor(()=>expect(fixture.value.loadQuery).toHaveBeenCalledWith(expect.objectContaining({q:'match in source six'})));
 expect(screen.getByText(incident.title)).toBeTruthy();
});
