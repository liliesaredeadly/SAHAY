// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {ResourceInventory} from './resource-inventory';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('rebases only after explicit latest-capacity review and preserves the unsaved draft',async()=>{
 Object.defineProperties(HTMLDialogElement.prototype,{showModal:{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}},close:{configurable:true,value:function(this:HTMLDialogElement){this.open=false;}}});
 const resource={id:'10000000-0000-4000-8000-000000000001',kind:'team',name:'Water team',need_domain:'food_water',base:'Depot',unit:'teams',capacity:5,reserved:1,available:4,version:3,checked_at:'2026-12-12T00:00:00Z'};
 const writes:any[]=[];
 vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{if(init.method==='POST'){writes.push(JSON.parse(String(init.body)));return writes.length===1?Response.json({error:'Capacity changed'},{status:409}):Response.json({resource});}return path.includes('?id=')?Response.json({resource:{...resource,version:4,reserved:2}}):Response.json({resources:[resource],hasMore:false});});
 render(<ResourceInventory/>);fireEvent.click(await screen.findByRole('button',{name:'Update capacity for Water team'}));
 fireEvent.change(screen.getByRole('spinbutton'),{target:{value:'8'}});fireEvent.change(screen.getByPlaceholderText('How and when was this capacity checked?'),{target:{value:'Counted physical stock'}});
 fireEvent.click(screen.getByRole('button',{name:'Save capacity'}));
 fireEvent.click(await screen.findByRole('button',{name:'Load latest capacity and keep draft'}));
 await screen.findByText('Active reservations currently hold 2 teams.');
 expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('8');
 expect((screen.getByPlaceholderText('How and when was this capacity checked?') as HTMLTextAreaElement).value).toBe('Counted physical stock');
 fireEvent.click(screen.getByRole('button',{name:'Save capacity'}));await waitFor(()=>expect(writes).toHaveLength(2));
 expect(writes[0]).toMatchObject({version:3,capacity:8});expect(writes[1]).toMatchObject({version:4,capacity:8,notes:'Counted physical stock'});
});
