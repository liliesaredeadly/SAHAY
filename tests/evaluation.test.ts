import {it,expect} from 'vitest';
import {measure,type LabelledFixture} from '../domains/intelligence/evaluation';
import type {IntelligenceResult} from '../domains/intelligence/types';
const fixture:LabelledFixture={id:'one',text:'help',location:null,expected:{location:null,people:null,injuries:null,disaster:null,needs:[],severity:null},duplicates:[]};
const output:IntelligenceResult={languages:[],normalizedText:null,reportedLocation:null,affectedPeople:null,injuries:null,disasterDomain:null,needs:[],severity:null,confidence:null,explanation:'Unknown',flags:['manual_verification_required'],evidence:[],suggestions:[],trace:[],duplicateCandidateIds:[]};
it('does not report a zero unsupported-claim rate when no factual claims were asserted',()=>{expect(measure([fixture],[output],[[]]).unsupportedClaimRate).toBeNull();});
it('counts invented facts and false duplicate candidates against labels',()=>{expect(measure([fixture],[{...output,reportedLocation:'Invented city',affectedPeople:500}],[['other']])).toMatchObject({extractionAccuracy:1/3,unsupportedClaimRate:1,duplicatePrecision:0});});
it('requires all labelled cases to have outputs before reporting metrics',()=>{expect(()=>measure([fixture],[],[])).toThrow();});
