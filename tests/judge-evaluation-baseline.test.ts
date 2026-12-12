import {afterEach,expect,it,vi} from 'vitest';
import {auditDevelopmentLabels,auditEvaluation} from '../scripts/audit-evaluation';
import type {LabelledFixture} from '../domains/intelligence/evaluation';

afterEach(()=>vi.unstubAllGlobals());
function fixture(expected:Partial<LabelledFixture['expected']>={}):LabelledFixture {
  return {id:crypto.randomUUID(),text:'Synthetic label audit.',location:null,duplicates:[],
    expected:{location:null,people:null,injuries:null,disaster:null,needs:[],severity:null,...expected}};
}

it('exposes critical and positive-fact misses even when unknown-field agreement is high',()=>{
  const network=vi.fn(()=>{throw Error('No network in the label audit.');});vi.stubGlobal('fetch',network);
  const report=auditDevelopmentLabels([
    fixture({people:2,severity:'S0',needs:['life_safety'],urgencies:{life_safety:'U0'}}),
    fixture(),fixture(),fixture(),
  ]);
  expect(report.alwaysAbstain.fieldAgreementIncludingUnknowns).toBeCloseTo(11/12);
  expect(report.alwaysAbstain.nonNullFactRecall).toEqual({value:0,denominator:1});
  expect(report.alwaysAbstain.criticalMissRate).toBe(1);
  expect(report.alwaysAbstain.immediateDangerMissRate).toEqual({value:1,denominator:1});
  expect(report.labelledPositiveFields).toEqual({location:0,people:1,injuries:0});
  expect(report.modelCalls).toBe(0);expect(network).not.toHaveBeenCalled();
});

it('reports absent positive examples as unmeasured and refuses live-mode flags',async()=>{
  const report=auditDevelopmentLabels([fixture()]);
  expect(report.alwaysAbstain.fieldAgreementIncludingUnknowns).toBe(1);
  expect(report.alwaysAbstain.nonNullFactRecall).toEqual({value:null,denominator:0});
  expect(report.alwaysAbstain.immediateDangerMissRate).toEqual({value:null,denominator:0});
  expect(report.alwaysAbstain.criticalMissRate).toBeNull();
  expect(()=>auditDevelopmentLabels([])).toThrow('Every labelled case');
  await expect(auditEvaluation(['--live'])).rejects.toThrow('never calls a model');
});

it.each([
  {injuries:undefined},
  {location:undefined},
  {people:undefined},
  {people:-1},
  {people:1.5},
  {injuries:42},
  {severity:'S9'},
  {needs:['unrecognized']},
  {urgencies:{life_safety:'U9'}},
  {needs:[],urgencies:{medical:'U0'}},
])('rejects incomplete or invalid labels before calculating agreement: %j',invalid=>{
  const malformed={...fixture(),expected:{...fixture().expected,...invalid}};
  expect(()=>auditDevelopmentLabels([malformed])).toThrow();
});

it('rejects malformed live-evaluation labels before reserving or calling a model',async()=>{
  const {evaluateFixtures}=await import('../scripts/evaluate');
  const invalid={...fixture(),expected:{...fixture().expected,injuries:undefined}};
  const generate=vi.fn(async()=>({model:'offline-fixture',latencyMs:0,data:{languages:['en'],reportedLocation:null,
    affectedPeople:null,peopleText:null,injuries:null,confidence:null,evidence:[],needs:[],observations:[]}}));
  const reserve=vi.fn(async()=>{}),gate=vi.fn(async()=>{});
  await expect(evaluateFixtures([invalid],{
    name:'offline-fixture',model:'offline-fixture',configured:true,supportsVideo:false,generate,
  },{reserve,gate})).rejects.toThrow();
  expect(generate).not.toHaveBeenCalled();expect(reserve).not.toHaveBeenCalled();expect(gate).not.toHaveBeenCalled();
});
