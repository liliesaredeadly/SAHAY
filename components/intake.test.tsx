// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
const context=vi.hoisted(()=>({role:'operator'}));
vi.mock('./workspace-provider',()=>({useWorkspace:()=>({demo:false,profile:{id:'operator',displayName:'Operator',role:context.role},reload:async()=>{},notify:()=>{}})}));
vi.mock('../domains/media/uploads',()=>({uploadAttachment:vi.fn()}));
import {Intake} from './intake';
afterEach(()=>{cleanup();context.role='operator';vi.unstubAllGlobals();});
it('retains only rejected bulk lines so retrying cannot resubmit accepted sources',async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify({accepted:[{report_id:'saved'}],errors:[{index:1,error:'Temporary admission limit'}]}),{status:202}));
 render(<Intake initialMode="bulk"/>);
 fireEvent.change(screen.getByLabelText(/One original message per line/),{target:{value:'Already accepted source\nNeeds retry source'}});
 fireEvent.click(screen.getByRole('button',{name:'Submit reports'}));
 await waitFor(()=>expect(screen.getByLabelText(/One original message per line/)).toHaveValue('Needs retry source'));
 expect(screen.getByText(/Temporary admission limit/)).toBeInTheDocument();
});
it('lets a field viewer submit an own source while keeping bulk intake unavailable',async()=>{
 context.role='field_viewer';
 let submitted:unknown;
 vi.stubGlobal('fetch',async(_path:string,init:RequestInit)=>{submitted=JSON.parse(init.body as string);return new Response(JSON.stringify({report_id:'own-report',incident_id:'own-incident'}),{status:202});});
 render(<Intake/>);
 expect(screen.getByRole('button',{name:'Bulk messages'})).toBeDisabled();
 expect(screen.getByText(/You can submit your own reports/)).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText(/What is happening/),{target:{value:'My own source report'}});
 expect(screen.getByRole('button',{name:'Submit private report'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button',{name:'Submit private report'}));
 await screen.findByText(/Source saved and queued/);
 expect(submitted).toMatchObject({text:'My own source report',channel:'web'});
});
it('accepts bulk source messages up to the server 12,000-character bound',()=>{
 render(<Intake initialMode="bulk"/>);
 fireEvent.change(screen.getByLabelText(/One original message per line/),{target:{value:'a'.repeat(3000)}});
 expect(screen.getByRole('button',{name:'Submit reports'})).toBeEnabled();
 fireEvent.change(screen.getByLabelText(/One original message per line/),{target:{value:'a'.repeat(12001)}});
 expect(screen.getByRole('button',{name:'Submit reports'})).toBeDisabled();
});
it('keeps own media caption and attachment selection available to a field viewer',()=>{
 context.role='field_viewer';
 render(<Intake initialMode="media"/>);
 expect(screen.getByLabelText('Choose source attachments')).toBeEnabled();
 expect(screen.getByLabelText(/Source caption/)).toBeEnabled();
 expect(screen.getByRole('button',{name:'Bulk messages'})).toBeDisabled();
});
