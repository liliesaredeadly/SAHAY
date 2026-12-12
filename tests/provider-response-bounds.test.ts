import {describe,expect,it,vi} from 'vitest';
import {createProvider} from '../packages/core/src/provider';
import {createTranscriber} from '../domains/media/transcribe';
const input={system:'Extract.',message:'Need water.',schema:{type:'object'}};
function streaming(size:number,headers:Record<string,string>={}) {
 const cancel=vi.fn();let remaining=size;
 const stream=new ReadableStream<Uint8Array>({pull(controller){if(remaining<=0){controller.close();return;}const bytes=Math.min(64*1024,remaining);remaining-=bytes;controller.enqueue(new Uint8Array(bytes).fill(32));},cancel});
 return {cancel,response:new Response(stream,{headers})};
}
function wav(){const data=Buffer.alloc(364);data.write('RIFF');data.writeUInt32LE(356,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(16000,24);data.writeUInt32LE(32000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(320,40);return data;}
describe('bounded external response bodies',()=>{
 const headersCases:Record<string,string>[]=[{}, {'content-length':'1'}, {'content-length':String(4*1024*1024)}];
 it.each(headersCases)('cancels oversized model responses before parsing, including misleading headers %j',async headers=>{
  const fixture=streaming(4*1024*1024,headers);
  const provider=createProvider({apiKey:'fixture',fetch:async()=>fixture.response});
  await expect(provider.generate(input)).rejects.toMatchObject({code:'RESPONSE_TOO_LARGE',retryable:false});
  expect(fixture.cancel).toHaveBeenCalled();
 });
 it('cancels oversized ASR responses and returns a safe failure',async()=>{
  const fixture=streaming(4*1024*1024);
  const result=await createTranscriber({apiKey:'fixture',fetch:async()=>fixture.response}).transcribe({audio:wav()});
  expect(result).toMatchObject({status:'failed',transcript:null});expect(fixture.cancel).toHaveBeenCalled();
 });
 it('keeps bounded valid JSON and ordinary malformed bodies on their existing paths',async()=>{
  const valid={choices:[{message:{role:'assistant',content:'{}'},finish_reason:'stop'}]};
  await expect(createProvider({apiKey:'fixture',fetch:async()=>Response.json(valid)}).generate(input)).resolves.toMatchObject({data:{}});
  await expect(createProvider({apiKey:'fixture',fetch:async()=>new Response('{broken')} ).generate(input)).rejects.toMatchObject({code:'INVALID_RESPONSE'});
 });
 it('cancels a stuck response body at the provider deadline',async()=>{
  vi.useFakeTimers();const cancel=vi.fn();
  const body=new ReadableStream<Uint8Array>({cancel});
  try{
   const pending=createProvider({apiKey:'fixture',timeoutMs:20,fetch:async()=>new Response(body)}).generate(input);
   const rejected=expect(pending).rejects.toMatchObject({code:'TIMEOUT',retryable:true});
   await vi.advanceTimersByTimeAsync(20);await rejected;expect(cancel).toHaveBeenCalled();
  }finally{vi.useRealTimers();}
 });
});
