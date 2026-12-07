import dotenv from 'dotenv';
import {readFile,writeFile} from 'node:fs/promises';
import {createProvider} from '../domains/intelligence/provider';
import {runIntelligence,duplicateCandidates} from '../domains/intelligence/pipeline';
import {measure,type LabelledFixture} from '../domains/intelligence/evaluation';
import {mapIncident} from '../domains/review/incident-mapper';
import {assessmentRecord} from '../domains/intelligence/assessment';
dotenv.config({path:['.env.local','.env'],quiet:true});
const legacy=process.env.AI_PROVIDER==='llama';const provider=createProvider({provider:legacy?'llama':'meta',apiKey:legacy?process.env.LLAMA_API_KEY:process.env.MODEL_API_KEY,model:legacy?process.env.LLAMA_MODEL:process.env.META_MODEL});
if(!provider.configured){console.error('Evaluation not run: configure the server-only model key first. No metrics were written.');process.exitCode=1;}
else{
 const dataset=JSON.parse(await readFile('eval/labelled-v2.json','utf8')) as {version:string;name:string;provenance:string;fixtures:LabelledFixture[]};
 const outputs=[];for(const fixture of dataset.fixtures){const output=await runIntelligence({text:fixture.text,reportedLocation:fixture.location},provider);if(output.flags.some(f=>['ai_failed','invalid_model_output','ai_unconfigured'].includes(f)))throw Error('Evaluation stopped because an analysis failed. No metrics were written.');outputs.push(output);}
 const incidents=outputs.map((output,index)=>{const fixture=dataset.fixtures[index];return mapIncident({id:fixture.id,...assessmentRecord(output),created_at:'2026-12-07T12:00:00Z',status:'active',verification_status:'needs_verification',original_reports:[{id:fixture.id,incident_id:fixture.id,original_text:fixture.text,reported_location:fixture.location,channel:'simulation',created_at:'2026-12-07T12:00:00Z',media_assets:[]}]});});
 const metrics=measure(dataset.fixtures,outputs,incidents.map(incident=>duplicateCandidates(incident,incidents)));
 const result={status:'evaluated',dataset:{name:dataset.name,version:dataset.version,samples:dataset.fixtures.length,provenance:dataset.provenance},model:provider.model,runAt:new Date().toISOString(),metrics,note:'Measured on a small synthetic development set, not independently validated. Extraction scores exact location/count/injury labels; classification scores exact disaster and need sets; urgency scores overall severity and each labelled need urgency; unsupported claims are asserted factual values contradicting labels. These are benchmark observations, not production guarantees.'};
 await writeFile('eval/results.json',JSON.stringify(result,null,2)+'\n');console.log('Evaluation recorded in eval/results.json. Review dataset provenance before citing metrics.');
}
