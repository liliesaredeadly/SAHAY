import { expect,it } from 'vitest';
import type { Report } from '../../../packages/core/src/types';
import { matchesView, mergeSnapshot } from './feed';
const report=(id:string,patch:Partial<Report>={}):Report=>({id,createdAt:'2026-12-07T10:00:00Z',updatedAt:'2026-12-07T10:00:00Z',version:1,message:'Source message',sourceType:'text',reportedLocation:null,priority:'high',reason:'Reported urgency',confidence:null,processingStatus:'ready',processingError:null,verificationStatus:'needs_verification',flags:[],extraction:null,assessment:null,suggestions:[],trace:[],model:null,saved:false,note:null,rejectionReason:null,media:null,verifiedLocation:null,duplicateCandidateIds:[],groupId:null,...patch});
it('buffers new arrivals while applying new versions without reordering existing cards',()=>{
 const result=mergeSnapshot({items:[report('a'),report('b')],pending:[],initialized:true},[report('new'),report('b',{version:2}),report('a')]);
 expect(result.items.map(item=>item.id)).toEqual(['a','b']);
 expect(result.items[1].version).toBe(2);
 expect(result.pending.map(item=>item.id)).toEqual(['new']);
});
it('retains a buffered arrival once and updates its processing state',()=>{
 const result=mergeSnapshot({items:[report('a')],pending:[report('new',{processingStatus:'processing'})],initialized:true},[report('new',{version:2,processingStatus:'ready'}),report('a')]);
 expect(result.pending).toHaveLength(1);
 expect(result.pending[0].processingStatus).toBe('ready');
});
it('keeps unassessed intake separate from the assessed urgency feed',()=>{
 expect(matchesView(report('intake',{priority:'unassessed'}),'all')).toBe(false);
 expect(matchesView(report('intake',{priority:'unassessed'}),'unassessed')).toBe(true);
 expect(matchesView(report('review',{verificationStatus:'rejected'}),'all')).toBe(false);
});
it('does not let operator location assessment hide missing source-location evidence',()=>{
 expect(matchesView(report('r',{assessment:{priority:'high',location:'Operator guess',people:null,injuries:null,resources:null,reason:'Needs checking'}}),'missing_location')).toBe(true);
 expect(matchesView(report('r',{reportedLocation:'Source school'}),'missing_location')).toBe(false);
});
