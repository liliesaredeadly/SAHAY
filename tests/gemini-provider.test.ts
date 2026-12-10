import {describe, expect, it, vi} from 'vitest';
import {createProvider,configuredProvider} from '../domains/intelligence/provider';
import {runIntelligence} from '../domains/intelligence/pipeline';
import {INTELLIGENCE_JSON_SCHEMA} from '../domains/intelligence/schema';

const input = {system:'Extract crisis facts.',message:'Need water.',schema:INTELLIGENCE_JSON_SCHEMA};
const response = (parts: unknown[], finishReason = 'STOP') => ({modelVersion:'gemini-test-001',
  candidates:[{content:{role:'model',parts},finishReason}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:10}});
const adapter = (body: unknown, status = 200) => {
  const transport = vi.fn<typeof fetch>(async()=>Response.json(body,{status}));
  return {transport,provider:createProvider({provider:'gemini',apiKey:'fixture-token',model:'gemini-test',fetch:transport})};
};

describe('server-side Gemini provider',()=>{
  it('uses Google generateContent, structured JSON, private header authentication and bounded inline images',async()=>{
    const {provider,transport} = adapter(response([{thought:true,text:'hidden'},{text:'{"location":null}'}]));
    const result = await provider.generate({...input,images:[{dataUrl:'data:image/jpeg;base64,AAAA',atSeconds:2}]});
    expect(result).toMatchObject({data:{location:null},model:'gemini-test-001',usage:{inputTokens:20,outputTokens:10}});
    const [url,options] = transport.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
    expect(options).toMatchObject({redirect:'error',method:'POST',headers:{'x-goog-api-key':'fixture-token'}});
    const body = JSON.parse(String(options?.body));
    expect(body).toMatchObject({systemInstruction:{parts:[{text:input.system}]},generationConfig:{responseMimeType:'application/json',
      responseJsonSchema:{additionalProperties:false,required:expect.arrayContaining(['evidence','needs','reportedLocation'])}}});
    expect(body.contents[0].parts).toContainEqual({inlineData:{mimeType:'image/jpeg',data:'AAAA'}});
    expect(body.generationConfig.responseJsonSchema.$schema).toBeUndefined();
  });
  it.each([
    [response([{text:'{}'}],'MAX_TOKENS'),'TRUNCATED'],[response([{text:'{}'}],'SAFETY'),'REFUSED'],
    [{promptFeedback:{blockReason:'SAFETY'}},'REFUSED'],[response([{text:'malformed JSON'}]),'INVALID_RESPONSE'],
    [response([{functionCall:{name:'lookup'}}]),'INVALID_RESPONSE'],
  ])('contains filtered, truncated and malformed responses',async(body,code)=>{
    await expect(adapter(body).provider.generate(input)).rejects.toMatchObject({code,retryable:false});
  });
  it('flags provider errors for manual assessment and never uses another provider credential',async()=>{
    const provider = configuredProvider({AI_PROVIDER:'gemini',MODEL_API_KEY:'fixture-meta-key',LLAMA_API_KEY:'fixture-llama-key'});
    expect(provider.configured).toBe(false);
    expect((await runIntelligence({text:'Need help'},provider)).flags).toContain('ai_unconfigured');
    expect(configuredProvider({AI_PROVIDER:'meta',GEMINI_API_KEY:'fixture'}).configured).toBe(false);
    expect(()=>configuredProvider({AI_PROVIDER:'typo',MODEL_API_KEY:'fixture'})).toThrow();
    const failed = adapter({error:{message:'private report'}},429);
    await expect(failed.provider.generate(input)).rejects.toMatchObject({status:429,retryable:true});
    const output=await runIntelligence({text:'Need help'},failed.provider);
    expect(output).toMatchObject({severity:null,needs:[],confidence:null,modelRun:{provider:'gemini'},flags:expect.arrayContaining(['ai_failed','manual_verification_required'])});
    expect(JSON.stringify(output)).not.toContain('private report');
  });
  it('rejects remote images, non-model paths and unofficial endpoints before sending input',async()=>{
    const {provider,transport} = adapter(response([{text:'{}'}]));
    await expect(provider.generate({...input,images:[{dataUrl:'https://example.test',atSeconds:null}]})).rejects.toMatchObject({code:'INVALID_INPUT'});
    expect(transport).not.toHaveBeenCalled();
    expect(()=>createProvider({provider:'gemini',model:'gemini-test/../../other'})).toThrow();
    expect(()=>createProvider({provider:'gemini',baseUrl:'https://example.test'})).toThrow();
  });
});
