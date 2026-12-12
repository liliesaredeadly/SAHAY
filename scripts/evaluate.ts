import dotenv from 'dotenv';
import {readFile, rename, rm, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {configuredProvider} from '../domains/intelligence/provider';
import {effectiveAiLimit} from '../domains/intelligence/budget';
import {runIntelligence,duplicateCandidates} from '../domains/intelligence/pipeline';
import {measure,EVALUATION_MEASUREMENT_VERSION} from '../domains/intelligence/evaluation';
import {parseLabelledDataset,parseLabelledFixtures} from '../domains/intelligence/evaluation-labels';
import {INTELLIGENCE_VERSIONS} from '../domains/intelligence/prompts';
import {mapIncident} from '../domains/review/incident-mapper';
import {assessmentRecord} from '../domains/intelligence/assessment';
import type {AIProvider} from '../packages/core/src/types';

/** Every attempted provider request uses the same lifetime reservation contract as production. */
export async function evaluateFixtures(input:unknown,provider:AIProvider,controls:{reserve:()=>Promise<void>;gate:()=>Promise<void>}) {
  const fixtures=parseLabelledFixtures(input);
  const outputs = [], elapsedMs = [];
  for (const fixture of fixtures) {
    let reservationFailure:unknown;
    const metered:AIProvider={...provider,generate:async input=>{
      try {await controls.reserve();await controls.gate();}
      catch(error){reservationFailure=error;throw error;}
      return provider.generate(input);
    }};
    const start = performance.now();
    const output = await runIntelligence({text:fixture.text,reportedLocation:fixture.location},metered);
    if(reservationFailure)throw reservationFailure;
    elapsedMs.push(Math.round(performance.now()-start));
    if (output.flags.some(flag => ['ai_failed','invalid_model_output','ai_unconfigured','invalid_intelligence_input'].includes(flag)))
      throw Error('A case could not be assessed. No metrics were written.');
    outputs.push(output);
  }
  return {outputs,elapsedMs};
}

export async function evaluate(args=process.argv.slice(2)) {
  const dataset = parseLabelledDataset(JSON.parse(await readFile('eval/labelled-v3.json','utf8')));
  if(!args.includes('--live')) {
    console.log(`Offline dataset inspection: ${dataset.fixtures.length} synthetic development cases. No model calls or accuracy measurement. Use --live only with an approved remaining shared budget.`);
    return;
  }
  if(args.some(arg=>arg!=='--live'))throw Error('Only --live is supported. No evaluation was started.');
  dotenv.config({path:['.env.local','.env'],quiet:true});
  const limit=effectiveAiLimit();
  if(limit===null)throw Error('Configure AI_MAX_CALLS explicitly within the approved 25-call lifetime ceiling. No evaluation was started.');
  const provider=configuredProvider();
  if(!provider.configured)throw Error('Live evaluation requires the selected server-side provider key. No evaluation was started.');
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)throw Error('Live evaluation requires the shared reservation database. No evaluation was started.');
  const {createClient}=await import('@supabase/supabase-js');
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(input,init)=>{
    const deadline=AbortSignal.timeout(15_000);return fetch(input,{...init,signal:init?.signal?AbortSignal.any([deadline,init.signal]):deadline});
  }}});
  const {data,error}=await db.from('ai_usage').select('count').eq('id','global').maybeSingle();
  const used=Number(data?.count??0);
  if(error||!Number.isSafeInteger(used)||used<0)throw Error('The shared budget counter is unavailable. No evaluation was started.');
  if(dataset.fixtures.length>limit-used)throw Error('AI_BUDGET_LIMIT: insufficient remaining shared reservations for this dataset. No evaluation was started.');
  const {createAiCallGate,workerSettings}=await import('../services/worker');
  const gate=createAiCallGate(workerSettings().rpm),signal=new AbortController().signal;
  const {outputs,elapsedMs}=await evaluateFixtures(dataset.fixtures,provider,{
    reserve:async()=>{const {error}=await db.rpc('reserve_ai_call',{p_limit:limit});if(error)throw Error('AI_BUDGET_LIMIT: shared reservation was refused. No further provider requests were sent.');},
    gate:()=>gate(signal),
  });
  const incidents = outputs.map((output,index) => {
    const fixture = dataset.fixtures[index], created = '2026-12-07T12:00:00Z';
    return mapIncident({id:fixture.id,...assessmentRecord(output),created_at:created,status:'active',verification_status:'needs_verification',
      original_reports:[{id:fixture.id,incident_id:fixture.id,original_text:fixture.text,reported_location:fixture.location,channel:'simulation',created_at:created,media_assets:[]}]});
  });
  const {denominators,...metrics} = measure(dataset.fixtures,outputs,incidents.map(incident=>duplicateCandidates(incident,incidents)), elapsedMs);
  const models = new Set(outputs.map(output => output.modelRun?.model ?? provider.model));
  const result = {status:'evaluated',executionMode:'live_metered',dataset:{name:dataset.name,version:dataset.version,samples:dataset.fixtures.length,provenance:dataset.provenance},
    provider:provider.name,model:[...models].join(', '),versions:INTELLIGENCE_VERSIONS,measurementVersion:EVALUATION_MEASUREMENT_VERSION,runAt:new Date().toISOString(),metrics,denominators,
    note:'This run measured the extraction and triage policy together on synthetic development cases. Independent operational validation is pending.'};
  const temporary = `eval/results.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    await rename(temporary,'eval/results.json');
  } finally { await rm(temporary,{force:true}); }
  console.log(`Recorded ${dataset.fixtures.length} cases in eval/results.json.`);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  await evaluate().catch(error => {console.error(error instanceof Error ? error.message : 'Evaluation failed.');process.exitCode=1;});
}
