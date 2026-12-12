// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {uploadAttachment} from '../domains/media/uploads';
const context=vi.hoisted(()=>({role:'operator'}));
vi.mock('./workspace-provider',()=>({useWorkspace:()=>({demo:false,profile:{id:'operator',displayName:'Operator',role:context.role},reload:async()=>{},notify:()=>{}})}));
vi.mock('../domains/media/uploads',()=>({uploadAttachment:vi.fn()}));
import {Intake} from './intake';
afterEach(()=>{cleanup();context.role='operator';vi.unstubAllGlobals();vi.mocked(uploadAttachment).mockReset();});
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
it('rejects an oversized serialized bulk draft before fetch and keeps every source for correction',async()=>{
 const send=vi.fn(async(_path:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify({accepted:100,errors:[]}),{status:202}));
 vi.stubGlobal('fetch',send);
 const draft=Array.from({length:100},()=> '\u0001'.repeat(7000)).join('\n');
 render(<Intake initialMode="bulk"/>);
 fireEvent.change(screen.getByLabelText(/One original message per line/),{target:{value:draft}});
 expect(screen.getByRole('button',{name:'Submit reports'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button',{name:'Submit reports'}));
 expect(await screen.findByRole('alert')).toHaveTextContent(/submit a smaller batch.*draft is preserved/i);
 expect(send).not.toHaveBeenCalled();
 expect(screen.getByLabelText(/One original message per line/)).toHaveValue(draft);
 expect(screen.getByRole('button',{name:'Submit reports'})).toBeEnabled();
 fireEvent.change(screen.getByLabelText(/One original message per line/),{target:{value:Array.from({length:100},(_,index)=>'Corrected synthetic source '+index).join('\n')}});
 fireEvent.click(screen.getByRole('button',{name:'Submit reports'}));
 await screen.findByText('100 reports received.');
 expect(send).toHaveBeenCalledOnce();
 expect(JSON.parse(send.mock.calls[0][1]?.body as string).messages).toHaveLength(100);
});
it('keeps own media caption and attachment selection available to a field viewer',()=>{
 context.role='field_viewer';
 render(<Intake initialMode="media"/>);
 expect(screen.getByLabelText('Choose source attachments')).toBeEnabled();
 expect(screen.getByLabelText(/Source caption/)).toBeEnabled();
 expect(screen.getByRole('button',{name:'Bulk messages'})).toBeDisabled();
});

it('retries one attachment with the same key and preserves acknowledged files when preview data arrives late', async () => {
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn().mockReturnValue('blob:preview');
    static revokeObjectURL = vi.fn();
  });
  const reportId = '20000000-0000-4000-8000-000000000001';
  const submitReport = vi.fn(async () => new Response(JSON.stringify({
    report_id: reportId, incident_id: reportId,
  }), {status: 202}));
  vi.stubGlobal('fetch', submitReport);
  const upload = vi.mocked(uploadAttachment);
  upload.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Upload receipt was lost.'));
  const first = new File(['first'], 'first.webm', {type: 'video/webm'});
  const second = new File(['second'], 'second.webm', {type: 'video/webm'});
  const {container} = render(<Intake initialMode="media"/>);

  const input = screen.getByLabelText('Choose source attachments');
  fireEvent.change(input, {target: {files: [first]}});
  fireEvent.change(input, {target: {files: [second]}});
  fireEvent.click(screen.getByRole('button', {name: 'Submit private report'}));
  await screen.findByText(/Upload receipt was lost/);

  const preview = container.querySelector('video')!;
  Object.defineProperty(preview, 'duration', {value: 31});
  fireEvent.loadedMetadata(preview);
  fireEvent.click(screen.getByRole('button', {name: 'Retry attachment upload'}));
  await screen.findByText(/Attachments uploaded privately/);

  expect(submitReport).toHaveBeenCalledOnce();
  expect(upload.mock.calls.map(([file]) => file)).toEqual([first, second, second]);
  expect(upload.mock.calls[1][4]).toEqual({owner: 'operator', key: expect.any(String)});
  expect(upload.mock.calls[2][4]).toEqual(upload.mock.calls[1][4]);
  expect(upload.mock.calls[0][4]?.key).not.toBe(upload.mock.calls[1][4]?.key);
});
