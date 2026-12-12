// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {demoIncidents,demoProfile} from '../lib/demo';
import {IncidentDetail} from './incident-detail';
afterEach(cleanup);
it('retains the first 100 audit actions while loading the next page',async()=>{
 Object.defineProperties(HTMLDialogElement.prototype,{showModal:{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}},close:{configurable:true,value:function(this:HTMLDialogElement){this.open=false;}}});
 const onAuditPage=vi.fn(async(cursor?:string|null)=>({entries:(cursor?[100]:Array.from({length:100},(_,i)=>i)).map(i=>({id:String(i),incidentId:'incident',actorId:null,action:'confirm',notes:'Checked action '+i,createdAt:'2026-12-12T00:00:00Z'})),nextCursor:cursor?null:'older'}));
 render(<IncidentDetail incident={demoIncidents[0]} profile={demoProfile} demo onAction={async()=>{}} onNeed={async()=>{}} onAuditPage={onAuditPage}/>);
 fireEvent.click(screen.getByRole('button',{name:'Audit history'}));await screen.findByText('Checked action 99');
 fireEvent.click(screen.getByRole('button',{name:'Load older actions'}));await screen.findByText('Checked action 100');
 expect(screen.getByText('Checked action 0')).toBeTruthy();expect(onAuditPage).toHaveBeenLastCalledWith('older');expect(screen.queryByRole('button',{name:'Load older actions'})).toBeNull();
});
