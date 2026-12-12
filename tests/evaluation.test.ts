import {it,expect} from 'vitest';
import {measure,type LabelledFixture} from '../domains/intelligence/evaluation';
import type {IntelligenceResult} from '../domains/intelligence/types';
const fixture:LabelledFixture={id:'one',text:'help',location:null,expected:{location:null,people:null,injuries:null,disaster:null,needs:[],severity:null},duplicates:[]};
const output:IntelligenceResult={languages:[],normalizedText:null,reportedLocation:null,affectedPeople:null,injuries:null,disasterDomain:null,needs:[],severity:null,confidence:null,explanation:'Unknown',flags:['manual_verification_required'],evidence:[],suggestions:[],trace:[],duplicateCandidateIds:[]};
it('does not report a zero unsupported-claim rate when no factual claims were asserted',()=>{expect(measure([fixture],[output],[[]]).unsupportedClaimRate).toBeNull();});
it('counts invented facts and false duplicate candidates against labels',()=>{expect(measure([fixture],[{...output,reportedLocation:'Invented city',affectedPeople:500}],[['other']])).toMatchObject({extractionAccuracy:1/3,unsupportedClaimRate:1,duplicatePrecision:0});});
it('requires all labelled cases to have outputs before reporting metrics',()=>{expect(()=>measure([fixture],[],[])).toThrow();});
it('uses separate populations for exact priority agreement, false escalations and missed critical cases',()=>{
  const labels = (['S0','S1','S3','S4',null] as const).map((severity,index)=>({...fixture,id:String(index),expected:{...fixture.expected,severity}}));
  const results = ([null,'S1','S0','S4','S1'] as const).map(severity=>({...output,severity}));
  const measured = measure(labels,results,labels.map(()=>[]),[1200,150,300,100,250]);
  expect(measured).toMatchObject({priorityAgreement:.5,falseEscalationRate:.5,criticalMissRate:.5,processingP50Ms:250,processingP95Ms:1200,
    denominators:{priorityAgreement:4,falseEscalationRate:2,criticalMissRate:2,processingP50Ms:5,processingP95Ms:5}});
});
it('keeps missing priority labels and absent latency measurements unmeasured',()=>{
  expect(measure([fixture],[output],[[]])).toMatchObject({priorityAgreement:null,falseEscalationRate:null,criticalMissRate:null,
    processingP50Ms:null,denominators:{criticalMissRate:0,processingP50Ms:0}});
  expect(()=>measure([fixture],[output],[[]],[Number.NaN])).toThrow();
});
it('compares the actual feed tier when a need outranks severity and treats S0 and U1 as the same critical tier',()=>{
  const medical= {domain:'medical' as const,title:'Reported medical need',urgency:'U1' as const,confidence:null,explanation:'',evidence:[]};
  const expected = {...fixture,expected:{...fixture.expected,severity:'S3' as const,needs:['medical' as const],urgencies:{medical:'U0' as const}}};
  expect(measure([expected],[{...output,severity:'S4',needs:[medical]}],[[]])).toMatchObject({priorityAgreement:1,criticalMissRate:0,falseEscalationRate:null,urgencyAccuracy:0});
  expect(measure([expected],[{...output,severity:'S3'}],[[]])).toMatchObject({priorityAgreement:0,criticalMissRate:1});
  expect(measure([{...fixture,expected:{...fixture.expected,severity:'S2'}}],[{...output,severity:'S4',needs:[medical]}],[[]])).toMatchObject({falseEscalationRate:1});
});

it('exposes an immediate-priority downgrade even when the four-tier Critical metric agrees',()=>{
  const immediate={...fixture,expected:{...fixture.expected,severity:'S0' as const}};
  const measured=measure([immediate],[{...output,severity:'S1'}],[[]]);
  expect(measured).toMatchObject({priorityAgreement:1,criticalMissRate:0,immediateDangerMissRate:1,
    denominators:{immediateDangerMissRate:1}});
});

it('measures immediate need priority independently of severity and keeps other cases out of its denominator',()=>{
  const immediate={...fixture,expected:{...fixture.expected,severity:'S3' as const,
    needs:['medical' as const],urgencies:{medical:'U0' as const}}};
  const medical={domain:'medical' as const,title:'Medical',urgency:'U0' as const,confidence:null,explanation:'',evidence:[]};
  expect(measure([immediate,fixture],[{...output,severity:'S3',needs:[medical]},output],[[],[]])).toMatchObject({
    immediateDangerMissRate:0,denominators:{immediateDangerMissRate:1}});
  expect(measure([fixture],[output],[[]])).toMatchObject({immediateDangerMissRate:null,denominators:{immediateDangerMissRate:0}});
});

it('separates recalled positive facts from the Unknown matches in field agreement',()=>{
  const labelled={...fixture,expected:{...fixture.expected,location:'Ward 4 school',people:2,injuries:'Broken leg'}};
  const measured=measure([labelled,fixture],[{...output,reportedLocation:' Ward 4 School ',affectedPeople:9},output],[[],[]]);
  expect(measured).toMatchObject({extractionAccuracy:4/6,nonNullFactRecall:1/3,denominators:{nonNullFactRecall:3}});
  expect(measure([fixture],[output],[[]])).toMatchObject({nonNullFactRecall:null,denominators:{nonNullFactRecall:0}});
});
