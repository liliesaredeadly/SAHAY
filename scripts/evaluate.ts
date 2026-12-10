import dotenv from 'dotenv';
import {readFile, rename, rm, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {configuredProvider} from '../domains/intelligence/provider';
import {runIntelligence,duplicateCandidates} from '../domains/intelligence/pipeline';
import {measure,type LabelledFixture} from '../domains/intelligence/evaluation';
import {INTELLIGENCE_VERSIONS} from '../domains/intelligence/prompts';
import {mapIncident} from '../domains/review/incident-mapper';
import {assessmentRecord} from '../domains/intelligence/assessment';

dotenv.config({path:['.env.local','.env'],quiet:true});
async function evaluate() {
  const provider = configuredProvider();
  if (!provider.configured) throw Error('Evaluation requires the selected provider’s server-side key. No metrics were written.');
  const dataset = JSON.parse(await readFile('eval/labelled-v3.json','utf8')) as {version:string;name:string;provenance:string;fixtures:LabelledFixture[]};
  const outputs = [], elapsedMs = [];
  for (const fixture of dataset.fixtures) {
    const start = performance.now();
    const output = await runIntelligence({text:fixture.text,reportedLocation:fixture.location},provider);
    elapsedMs.push(Math.round(performance.now()-start));
    if (output.flags.some(flag => ['ai_failed','invalid_model_output','ai_unconfigured','invalid_intelligence_input'].includes(flag)))
      throw Error('A case could not be assessed. No metrics were written.');
    outputs.push(output);
  }
  const incidents = outputs.map((output,index) => {
    const fixture = dataset.fixtures[index], created = '2026-12-07T12:00:00Z';
    return mapIncident({id:fixture.id,...assessmentRecord(output),created_at:created,status:'active',verification_status:'needs_verification',
      original_reports:[{id:fixture.id,incident_id:fixture.id,original_text:fixture.text,reported_location:fixture.location,channel:'simulation',created_at:created,media_assets:[]}]});
  });
  const {denominators,...metrics} = measure(dataset.fixtures,outputs,incidents.map(incident=>duplicateCandidates(incident,incidents)), elapsedMs);
  const models = new Set(outputs.map(output => output.modelRun?.model ?? provider.model));
  const result = {status:'evaluated',dataset:{name:dataset.name,version:dataset.version,samples:dataset.fixtures.length,provenance:dataset.provenance},
    provider:provider.name,model:[...models].join(', '),versions:INTELLIGENCE_VERSIONS,runAt:new Date().toISOString(),metrics,denominators,
    note:'This run measured the extraction and triage policy together on synthetic development cases. Independent operational validation is pending.'};
  const temporary = `eval/results.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    await rename(temporary,'eval/results.json');
  } finally { await rm(temporary,{force:true}); }
  console.log(`Recorded ${dataset.fixtures.length} cases in eval/results.json.`);
}
await evaluate().catch(error => {console.error(error instanceof Error ? error.message : 'Evaluation failed.');process.exitCode=1;});
