// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {OperationsAudit} from './operations-audit';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('shows recorded before/after values and pages older resource history without losing the first page',async()=>{
 Object.defineProperties(HTMLDialogElement.prototype,{showModal:{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}},close:{configurable:true,value:function(this:HTMLDialogElement){this.open=false;}}});
 vi.stubGlobal('fetch',async(path:string)=>Response.json({entries:[{id:path.includes('cursor=')?'old':'new',incidentId:null,actorId:'operator',actorRole:'operator',action:'resource_capacity_recorded',notes:path.includes('cursor=')?'Older check':'Physical stock checked',createdAt:'2026-12-12T00:00:00Z',detail:{previous_capacity:2,capacity:4,reserved:1,version:2}}],nextCursor:path.includes('cursor=')?null:'older'}));
 render(<OperationsAudit resourceId="10000000-0000-4000-8000-000000000001"/>);fireEvent.click(screen.getByRole('button',{name:'Capacity history'}));await screen.findByText('Capacity 2 → 4');
 fireEvent.click(screen.getByRole('button',{name:'Load older actions'}));await screen.findByText('Older check');expect(screen.getByText('Physical stock checked')).toBeTruthy();expect(screen.queryByRole('button',{name:'Load older actions'})).toBeNull();
});
