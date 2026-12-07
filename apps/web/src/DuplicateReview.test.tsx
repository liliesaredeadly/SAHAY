// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach,expect,it,vi } from 'vitest';
import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import type { Report } from '../../../packages/core/src/types';
import { DuplicateReview } from './DuplicateReview';
const source:Report={id:'a',createdAt:'2026-12-07T10:00:00Z',updatedAt:'2026-12-07T10:00:00Z',version:3,message:'Synthetic roof report',sourceType:'text',reportedLocation:null,priority:'high',reason:'Source needs review',confidence:null,processingStatus:'ready',processingError:null,verificationStatus:'needs_verification',flags:[],extraction:null,assessment:{priority:'high',location:'Operator school',people:null,injuries:null,resources:null,reason:'Unverified call'},suggestions:[],trace:[],model:null,saved:false,note:null,rejectionReason:null,media:null,verifiedLocation:null,duplicateCandidateIds:['b'],groupId:null};
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('never enables grouping when source location is missing even if operator locations agree',async()=>{
 vi.stubGlobal('fetch',async()=>new Response(JSON.stringify({report:{...source,id:'b',reportedLocation:'Operator school'}})));
 render(<DuplicateReview source={source} candidateId="b" onClose={vi.fn()} onGrouped={vi.fn()}/>);
 await screen.findByText('Candidate source');
 expect(screen.getByRole('button',{name:'Confirm same event'})).toBeDisabled();
 expect(screen.getByText(/Missing source location/)).toBeInTheDocument();
});
it('requires an explicit same-event acknowledgment and sends only the reviewed report IDs',async()=>{
 let sent:unknown;
 vi.stubGlobal('fetch',async(path:string,init?:RequestInit)=>{
  if(path==='/api/groups'){sent=JSON.parse(init?.body as string);return new Response(JSON.stringify({groupId:'group-1',reports:[{...source,groupId:'group-1'}]}));}
  return new Response(JSON.stringify({report:{...source,id:'b',reportedLocation:'Source school'}}));
 });
 const onGrouped=vi.fn();
 render(<DuplicateReview source={{...source,reportedLocation:'Source school'}} candidateId="b" onClose={vi.fn()} onGrouped={onGrouped}/>);
 await screen.findByText('Candidate source');
 expect(screen.getByRole('button',{name:'Confirm same event'})).toBeDisabled();
 fireEvent.click(screen.getByLabelText(/I reviewed both original sources/));
 fireEvent.click(screen.getByRole('button',{name:'Confirm same event'}));
 await screen.findByText(/Group recorded/);
 expect(sent).toEqual({reportIds:['a','b']});
 expect(onGrouped).toHaveBeenCalledWith([expect.objectContaining({groupId:'group-1'})]);
});
