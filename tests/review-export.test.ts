import {expect,it} from 'vitest';
import {exportCsv} from '../domains/review/export';
it('exports a summary without source, media, coordinates or formula execution',()=>{
 const csv=exportCsv([{id:'id',title:'=1+2,"quoted"',severity:null,status:'active',verificationStatus:'confirmed',needs:[{domain:'medical',status:'OPEN'}],createdAt:'2026-12-12',updatedAt:'2026-12-12',latitude:12,longitude:77,reports:[{originalText:'private source',media:[{playbackUrl:'https://secret'}]}]} as any]);
 expect(csv).toContain('"\'=1+2,""quoted"""');expect(csv).toContain('medical:OPEN');
 for(const secret of ['private source','https://secret','latitude','longitude'])expect(csv).not.toContain(secret);
});
it('preserves generated incident IDs while masking personal data in titles',()=>{
 const csv=exportCsv([{id:'10000000-0000-4000-8000-000000000001',title:'Call 9876543210',severity:null,status:'active',verificationStatus:'confirmed',needs:[],createdAt:'2026-12-12',updatedAt:'2026-12-12'} as any]);
 expect(csv).toContain('10000000-0000-4000-8000-000000000001');expect(csv).toContain('Call [PHONE]');expect(csv).not.toContain('9876543210');
});
