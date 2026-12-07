import {expect,it} from 'vitest';
import {mergeIncidents,sortIncidents,urgencyRank} from './incident-feed';
import type {Incident} from '../types/domain';
const incident=(id:string,version=1)=>({id,version} as Incident);
it('uses the same newest-first tie breaks as the database queue',()=>{
 const older={...incident('a'),createdAt:'2026-12-01T01:00:00Z'};
 const newer={...older,id:'b',createdAt:'2026-12-02T01:00:00Z'};
 expect(sortIncidents([older,newer,{...newer,id:'c'}]).map(row=>row.id)).toEqual(['c','b','a']);
});
it('buffers new incidents without moving existing cards or losing version updates',()=>{
 const result=mergeIncidents({items:[incident('a'),incident('b')],pending:[],initialized:true},[incident('new'),incident('b',2),incident('a')]);
 expect(result.items.map(item=>item.id)).toEqual(['a','b']);expect(result.items[1].version).toBe(2);expect(result.pending.map(item=>item.id)).toEqual(['new']);
});
it('ranks immediate U0 above U4 and keeps missing urgency unassessed',()=>{
 expect(urgencyRank('U0')).toBe(0);expect(urgencyRank('U4')).toBe(4);expect(urgencyRank(null)).toBe(5);
});
it('opens a new feed with immediate needs ahead of moderate incidents without using confidence',()=>{
 const data=[{...incident('moderate'),severity:'S3',needs:[{urgency:'U3',status:'OPEN'}],confidence:.99},{...incident('immediate'),severity:'S4',needs:[{urgency:'U0',status:'OPEN'}],confidence:.1},{...incident('unknown'),severity:null,needs:[],confidence:null}] as Incident[];
 expect(mergeIncidents({items:[],pending:[],initialized:false},data).items.map(item=>item.id)).toEqual(['immediate','moderate','unknown']);
});
