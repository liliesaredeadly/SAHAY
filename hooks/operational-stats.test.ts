import {expect,it} from 'vitest';
import type {Incident} from '../types/domain';
import {deriveDemoStats} from './operational-stats';
it('derives demo counts from all canonical incidents and distinct preserved sources without summing people',()=>{
 const scenarios=[
  {id:'a',status:'active',severity:'S4',disasterDomain:'flood',verificationStatus:'needs_verification',reports:[{id:'source-a'}],needs:[{domain:'rescue_evacuation',urgency:'U0',status:'OPEN'},{domain:'food_water',urgency:'U3',status:'RESOLVED'}]},
  {id:'b',status:'resolved',severity:'S2',disasterDomain:'fire',verificationStatus:'confirmed',reports:[{id:'source-b'}],needs:[{domain:'food_water',urgency:'U2',status:'RESOLVED'}]},
  {id:'c',status:'active',severity:null,disasterDomain:null,verificationStatus:'needs_verification',reports:[{id:'source-c'}],needs:[]},
  {id:'child',canonicalIncidentId:'a',status:'active',severity:'S0',disasterDomain:'flood',verificationStatus:'needs_verification',reports:[{id:'source-a'}],needs:[{domain:'medical',urgency:'U0',status:'OPEN'}]},
 ] as Incident[];
 expect(deriveDemoStats(scenarios)).toEqual({total:3,totalReported:3,active:2,critical:1,awaitingVerification:2,unassessed:1,openNeeds:1,resolved:1,severity:{S4:1,S2:1,unknown:1},disasters:{flood:1,fire:1,unknown:1},needs:{rescue_evacuation:1,food_water:2}});
});
