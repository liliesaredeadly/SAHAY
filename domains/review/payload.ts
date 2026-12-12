import 'server-only';

// Leave room below the platform's 4.5 MB buffered-response ceiling for envelopes.
export const REVIEW_RESPONSE_BYTES=4_000_000;
export const REVIEW_PAGE_BYTES=REVIEW_RESPONSE_BYTES-64*1024;

/** Consume a prefix only. Unavailable rows can advance; an excluded row cannot. */
export function bytePrefix<T>(rows:T[],value:(row:T)=>unknown|undefined,maxBytes=REVIEW_PAGE_BYTES){
 let bytes=2,consumed=0,included=0;
 for(const row of rows){
  const item=value(row);
  if(item===undefined){consumed++;continue;}
  const size=Buffer.byteLength(JSON.stringify(item),'utf8')+(included?1:0);
  if(included&&bytes+size>maxBytes)break;
  // An indivisible oversized item is returned intact using reviewResult's stream.
  bytes+=size;consumed++;included++;
  if(bytes>maxBytes)break;
 }
 return rows.slice(0,consumed);
}

/** Explicit streaming preserves a large indivisible DTO without cutting evidence. */
export function reviewResult(data:unknown){
 const text=JSON.stringify(data),headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 if(Buffer.byteLength(text,'utf8')<=REVIEW_RESPONSE_BYTES)return new Response(text,{headers});
 let bytes:Uint8Array|null=new TextEncoder().encode(text),offset=0;
 return new Response(new ReadableStream<Uint8Array>({
  pull(controller){
   if(!bytes)return;
   const end=Math.min(offset+64*1024,bytes.byteLength);
   controller.enqueue(bytes.subarray(offset,end));offset=end;
   if(offset===bytes.byteLength){bytes=null;controller.close();}
  },
  cancel(){bytes=null;},
 }),{headers});
}
