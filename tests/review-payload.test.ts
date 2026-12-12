import {expect,it,vi} from 'vitest';
import {listIncidents,linkedSourcePage,listExportIncidents} from '../domains/review/incidents';
import {decodeQueueCursor} from '../domains/review/queue';
import {reviewResult,REVIEW_RESPONSE_BYTES,REVIEW_PAGE_BYTES} from '../domains/review/payload';
import {NEED_DOMAINS} from '../types/domain';

const id=(n:number)=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function row(n:number,text:string,needEvidence=12){
 const evidence={field:'need',quote:text,source:'text',atSeconds:null};
 return {id:id(n),status:'active',verification_status:'needs_verification',title:'Source',severity:null,created_at:'2026-12-12T00:00:00.000Z',updated_at:'2026-12-12T00:00:00.000Z',version:1,original_reports:[{id:id(n+1000),incident_id:id(n),original_text:text,channel:'web',processing_status:'ready',created_at:'2026-12-12T00:00:00.000Z'}],evidence:Array.from({length:60},()=>({...evidence})),humanitarian_needs:NEED_DOMAINS.map((domain,j)=>({id:id(n*10_000+j),incident_id:id(n),domain,title:domain,explanation:'Human verification required.',status:'OPEN',version:1,evidence:Array.from({length:needEvidence},()=>({...evidence}))}))};
}
function database(rows:ReturnType<typeof row>[],missing=new Set<string>()){
 const queue=rows.map(r=>({id:r.id,status:'active',queue_rank:0,created_at:r.created_at}));
 const rpc=vi.fn(async(name:string,args:Record<string,any>)=>{
  if(name==='review_queue_ids'){const after=args.p_cursor?queue.findIndex(r=>r.id===args.p_cursor.id)+1:0;return {data:queue.slice(after,after+101),error:null};}
  if(name==='review_linked_source_page')return {data:queue.filter(r=>!args.p_after||r.id>args.p_after).slice(0,21),error:null};
  return {data:[],error:null};
 });
 const select=vi.fn(()=>({in:(_key:string,ids:string[])=>({limit:async()=>({data:rows.filter(r=>ids.includes(r.id)&&!missing.has(r.id)),error:null})}),eq:()=>({maybeSingle:async()=>({data:{canonical_incident_id:null},error:null})})}));
 return {rpc,select,from:()=>({select})} as any;
}
it('paginates large Unicode queue DTOs by bytes without skipping the first excluded row',async()=>{
 const rows=Array.from({length:10},(_,n)=>row(n+1,'ह'.repeat(2000))),db=database(rows),seen:string[]=[];
 let cursor:string|null=null;
 do{const page=await listIncidents(db,cursor);expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(REVIEW_RESPONSE_BYTES);expect(page.incidents.length).toBeGreaterThan(0);expect(page.incidents.length).toBeLessThan(10);seen.push(...page.incidents.map(i=>i.id));if(page.nextCursor)expect(decodeQueueCursor(page.nextCursor).id).toBe(page.incidents.at(-1)?.id);cursor=page.nextCursor;}while(cursor);
 expect(seen).toEqual(rows.map(r=>r.id));expect(new Set(seen).size).toBe(rows.length);
 const first=await listIncidents(db);expect(first.incidents[0].needs.map(need=>[need.domain,need.evidence.length])).toEqual(NEED_DOMAINS.map(domain=>[domain,12]));
});
it('keeps known-ID refreshes complete and advances through unavailable hydration rows',async()=>{
 const rows=Array.from({length:8},(_,n)=>row(n+1,'ह'.repeat(2000))),db=database(rows,new Set([id(1)]));
 const refresh=await listIncidents(db,null,false,null,rows.map(r=>r.id));expect(refresh.incidents.map(i=>i.id)).toEqual(rows.slice(1).map(r=>r.id));
 const first=await listIncidents(db);expect(first.incidents[0].id).toBe(id(2));expect(decodeQueueCursor(first.nextCursor!).id).toBe(first.incidents.at(-1)?.id);
 const empty=await listIncidents(database(rows,new Set(rows.map(r=>r.id))));expect(empty).toEqual({incidents:[],nextCursor:null});
});
it('pages complete linked-source report/evidence pairs with exact continuation',async()=>{
 const rows=Array.from({length:11},(_,n)=>row(n+1,'\u0001'.repeat(2000))),db=database(rows),reports:string[]=[],quotes:string[]=[];
 let cursor:string|null=null;
 do{const page=await linkedSourcePage(db,id(999),cursor);expect(page).not.toBeNull();expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(REVIEW_RESPONSE_BYTES);reports.push(...page!.reports.map(r=>r.id));quotes.push(...page!.evidence.map(e=>e.quote));cursor=page!.nextCursor;}while(cursor);
 expect(reports).toEqual(rows.map(r=>r.original_reports[0].id));expect(quotes).toEqual(rows.flatMap(r=>r.evidence.map(e=>e.quote)));
});
it('retains a single oversized item and streams its lossless private JSON in bounded chunks',async()=>{
 // The database has no evidence-byte/need-domain uniqueness bound. Preserve this
 // older valid row even though current model extraction normally produces less.
 const source=row(1,'ह'.repeat(2000),100),page=await listIncidents(database([source,row(2,'next')])) ;
 expect(page.incidents).toHaveLength(1);expect(decodeQueueCursor(page.nextCursor!).id).toBe(source.id);
 const response=reviewResult(page),reader=response.body!.getReader(),chunks:Uint8Array[]=[];let bytes=0;
 expect(response.headers.get('Content-Length')).toBeNull();expect(response.headers.get('Cache-Control')).toBe('private, no-store');expect(response.headers.get('Content-Type')).toContain('application/json');
 for(;;){const {value,done}=await reader.read();if(done)break;expect(value.byteLength).toBeLessThanOrEqual(64*1024);chunks.push(value);bytes+=value.byteLength;}
 expect(bytes).toBeGreaterThan(REVIEW_RESPONSE_BYTES);const decoded=JSON.parse(Buffer.concat(chunks).toString('utf8'));expect(decoded).toEqual(page);
 const following=await listIncidents(database([source,row(2,'next')]),page.nextCursor);expect(following.incidents.map(i=>i.id)).toEqual([id(2)]);
});
it('can cancel an oversized JSON response and keeps normal pages below the reserved byte budget',async()=>{
 expect(REVIEW_PAGE_BYTES).toBeLessThan(REVIEW_RESPONSE_BYTES);
 const response=reviewResult({text:'😀'.repeat(1_100_000)}),reader=response.body!.getReader();expect((await reader.read()).done).toBe(false);await reader.cancel();expect((await reader.read()).done).toBe(true);
 expect(await reviewResult({text:'ह\u0001😀'}).json()).toEqual({text:'ह\u0001😀'});
});
it('advances the existing 100-row cursor even when its hydration rows disappear',async()=>{
 const rows=Array.from({length:101},(_,n)=>row(n+1,'valid source')),db=database(rows,new Set(rows.slice(0,100).map(r=>r.id)));
 const first=await listIncidents(db);expect(first.incidents).toEqual([]);expect(decodeQueueCursor(first.nextCursor!).id).toBe(id(100));
 const second=await listIncidents(db,first.nextCursor);expect(second.incidents.map(i=>i.id)).toEqual([id(101)]);expect(second.nextCursor).toBeNull();
});
it('loads only CSV columns and keeps the exact filter and cursor under the same RLS query',async()=>{
 const db=database([row(1,'ह'.repeat(2000))]),page=await listExportIncidents(db,null,{status:'resolved',q:'source'});
 expect(db.rpc).toHaveBeenCalledWith('review_queue_ids',expect.objectContaining({p_query:{status:'resolved',q:'source'},p_cursor:null,p_ids:null}));
 expect(db.select).toHaveBeenCalledWith('id,title,severity,status,verification_status,created_at,updated_at,humanitarian_needs(domain,status)');
 expect(page.incidents).toHaveLength(1);expect(page.incidents[0]).not.toHaveProperty('reports');expect(page.incidents[0].needs).toEqual(NEED_DOMAINS.map(domain=>({domain,status:'OPEN'})));
});
it('does not split an oversized source across reports, media transcripts or evidence',async()=>{
 const base=row(1,'\u0001'.repeat(2000)),transcript='\u0001'.repeat(100_000),normalized='\u0001'.repeat(400_000);
 const source={...base,original_reports:[{...base.original_reports[0],normalized_text:normalized,media_assets:Array.from({length:4},(_,n)=>({id:id(n+2000),report_id:id(1001),kind:'audio',status:'ready',filename:'source.wav',mime:'audio/wav',bytes:1000,transcript}))}]};
 const db=database([source,row(2,'next')]),page=await linkedSourcePage(db,id(999),null);
 expect(page!.reports.map(r=>r.id)).toEqual([id(1001)]);expect(page!.nextCursor).toBe(id(1));expect(page!.evidence).toHaveLength(60);
 const response=reviewResult(page);expect(Buffer.byteLength(JSON.stringify(page))).toBeGreaterThan(REVIEW_RESPONSE_BYTES);const decoded=await response.json();expect(decoded.reports[0].normalizedText).toBe(normalized);expect(decoded.reports[0].media.map((media:{transcript:string})=>media.transcript)).toEqual(Array(4).fill(transcript));
 const second=await linkedSourcePage(db,id(999),page!.nextCursor);expect(second!.reports.map(r=>r.id)).toEqual([id(1002)]);expect(second!.nextCursor).toBeNull();
});
