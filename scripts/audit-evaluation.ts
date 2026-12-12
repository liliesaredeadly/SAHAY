import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {measure} from '../domains/intelligence/evaluation';
import {parseLabelledDataset,parseLabelledFixtures} from '../domains/intelligence/evaluation-labels';
import type {IntelligenceResult} from '../domains/intelligence/types';

/** A label-distribution diagnostic, never a model run or deployable evaluation. */
export function auditDevelopmentLabels(input:unknown) {
  const fixtures=parseLabelledFixtures(input);
  const outputs:IntelligenceResult[]=fixtures.map(()=>({
    languages:[],normalizedText:null,disasterDomain:null,reportedLocation:null,
    affectedPeople:null,injuries:null,confidence:null,severity:null,needs:[],
    explanation:'Synthetic always-abstain baseline; no model was called.',
    flags:['manual_verification_required','severity_requires_review'],evidence:[],
    suggestions:[],trace:[],duplicateCandidateIds:[],
  }));
  const measured=measure(fixtures,outputs,fixtures.map(()=>[]));
  const fieldSupport={
    location:fixtures.filter(fixture=>fixture.expected.location!==null).length,
    people:fixtures.filter(fixture=>fixture.expected.people!==null).length,
    injuries:fixtures.filter(fixture=>fixture.expected.injuries!==null).length,
  };
  const positiveFacts=Object.values(fieldSupport).reduce((sum,value)=>sum+value,0);
  const immediate=fixtures.filter(fixture=>fixture.expected.severity==='S0'||
    Object.values(fixture.expected.urgencies??{}).some(urgency=>urgency==='U0')).length;
  return {
    mode:'offline_label_audit' as const,modelCalls:0,samples:fixtures.length,
    labelledPositiveFields:fieldSupport,
    alwaysAbstain:{
      fieldAgreementIncludingUnknowns:measured.extractionAccuracy,
      nonNullFactRecall:{value:positiveFacts?0:null,denominator:positiveFacts},
      criticalMissRate:measured.criticalMissRate,
      immediateDangerMissRate:{value:immediate?1:null,denominator:immediate},
    },
    note:'A high unknown-field agreement can coexist with zero recall of reported facts and missed emergencies. This diagnostic does not measure AI accuracy, calibration, translation, media, or operational performance.',
  };
}

export async function auditEvaluation(args=process.argv.slice(2)) {
  if(args.length)throw Error('This offline label audit accepts no flags and never calls a model.');
  const dataset=parseLabelledDataset(JSON.parse(await readFile(new URL('../eval/labelled-v3.json',import.meta.url),'utf8')));
  console.log(JSON.stringify({...auditDevelopmentLabels(dataset.fixtures),dataset:{
    name:dataset.name,version:dataset.version,provenance:dataset.provenance,
  }},null,2));
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  await auditEvaluation().catch(error=>{
    console.error(error instanceof Error?error.message:'Label audit failed.');process.exitCode=1;
  });
}
