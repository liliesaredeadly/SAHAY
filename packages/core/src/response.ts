/** HTTP response bytes are bounded before decoding or JSON allocation. */
export class ResponseTooLarge extends Error {
 constructor(){super('The upstream response exceeded its byte limit.');this.name='ResponseTooLarge';}
}
export async function boundedJson(response:Response,maximumBytes:number,signal?:AbortSignal):Promise<unknown>{
 const announced=response.headers.get('content-length');
 if(announced&&/^\d+$/.test(announced)&&Number(announced)>maximumBytes){void response.body?.cancel().catch(()=>{});throw new ResponseTooLarge();}
 const reader=response.body?.getReader();
 if(!reader)throw new Error('Empty upstream response.');
 const cancel=()=>{void reader.cancel().catch(()=>{});};
 signal?.addEventListener('abort',cancel,{once:true});
 const decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,text='';
 try{
  signal?.throwIfAborted();
  for(;;){
   const chunk=await reader.read();signal?.throwIfAborted();
   if(chunk.done)break;
   bytes+=chunk.value.byteLength;
   if(bytes>maximumBytes){cancel();throw new ResponseTooLarge();}
   text+=decoder.decode(chunk.value,{stream:true});
  }
  text+=decoder.decode();return JSON.parse(text);
 }catch(error){cancel();throw error;}
 finally{signal?.removeEventListener('abort',cancel);reader.releaseLock();}
}
