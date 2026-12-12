// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
const context=vi.hoisted(()=>({profile:{id:'operator',role:'operator'}}));
vi.mock('./workspace-provider',()=>({useWorkspace:()=>({demo:false,profile:context.profile})}));
import {PrivateReportSource} from './private-report-source';
afterEach(()=>{cleanup();vi.unstubAllGlobals();context.profile={id:'operator',role:'operator'};});

it('opens an original only on an explicit action and clears its visible data when the report changes',async()=>{
  const fetch=vi.fn(async()=>new Response(JSON.stringify({available:true,text:'Private source phone 9876543210',reportedLocation:null,attachments:[]})));
  vi.stubGlobal('fetch',fetch);
  const view=render(<PrivateReportSource reportId="first"/>);
  expect(fetch).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'View private original'}));
  await screen.findByText('Private source phone 9876543210');
  view.rerender(<PrivateReportSource reportId="second"/>);
  expect(screen.queryByText('Private source phone 9876543210')).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:'View private original'})).toBeInTheDocument();
});

it('does not offer private originals to a field viewer',()=>{
  context.profile.role='field_viewer';render(<PrivateReportSource reportId="own"/>);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('does not leave another report disabled by an interrupted previous private read',()=>{
  vi.stubGlobal('fetch',()=>new Promise<Response>(()=>{}));
  const view=render(<PrivateReportSource reportId="first"/>);
  fireEvent.click(screen.getByRole('button',{name:'View private original'}));
  view.rerender(<PrivateReportSource reportId="second"/>);
  expect(screen.getByRole('button',{name:'View private original'})).toBeEnabled();
});
