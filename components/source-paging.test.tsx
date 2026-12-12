// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {demoIncidents,demoProfile} from '../lib/demo';
import {IncidentDetail} from './incident-detail';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('keeps existing evidence while making further accepted linked reports reachable',async()=>{
 const incident={...demoIncidents[0],linkedSourcesNextCursor:'10000000-0000-4000-8000-000000000005'};
 vi.stubGlobal('fetch',async(path:string)=>path.includes('/sources?')?Response.json({reports:[{...incident.reports[0],id:'extra',originalText:'Additional accepted source'}],evidence:[],nextCursor:null}):Response.json({}));
 render(<IncidentDetail incident={incident} profile={demoProfile} onAction={async()=>{}} onNeed={async()=>{}}/>);
 fireEvent.click(screen.getByRole('button',{name:'Load more linked sources'}));await screen.findByText('Additional accepted source');
 expect(screen.getByText(incident.reports[0].originalText)).toBeTruthy();expect(screen.queryByRole('button',{name:'Load more linked sources'})).toBeNull();
});
