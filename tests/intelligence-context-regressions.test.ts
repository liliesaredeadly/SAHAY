import {describe,expect,it} from 'vitest';
import {runIntelligence} from '../domains/intelligence/pipeline';
import type {AIProvider} from '../packages/core/src/types';

const ev=(quote:string,field='urgency')=>({field,quote,source:'text' as const,atSeconds:null,confidence:null});
function provider(text:string,languages=['en'],extra:Record<string,unknown>={}):AIProvider {
 return {name:'offline-fixture',model:'policy-fixture',configured:true,supportsVideo:false,generate:async()=>({model:'policy-fixture',latencyMs:0,data:{languages,reportedLocation:null,affectedPeople:null,peopleText:null,injuries:null,confidence:null,evidence:[ev(text)],needs:[],observations:[],...extra}})};
}

describe('source context policy, not live model accuracy',()=>{
 it.each([
  ['en','Yesterday was a drill. People are drowning now.'],
  ['en','This is not a drill. People are drowning now.'],
  ['hi','कल अभ्यास था। लोग अभी डूब रहे हैं।'],
  ['bn','গতকাল মহড়া ছিল। আমরা ডুবে যাচ্ছি।'],
  ['hi-Latn','Kal mock drill tha. Abhi log phanse hain, paani badh raha hai.'],
  ['bn-Latn','Gotokal mohora chhilo. Amra aatke achi, jol barchhe.'],
  ['en','Yesterday was a drill. Abhi people trapped, water rising 😭'],
 ])('retains independent present danger after past/negated context in %s',async(language,text)=>{
  const result=await runIntelligence({text},provider(text,[language]));
  expect(result.severity).toBe('S0');
  expect(result.flags).toContain('manual_verification_required');
  expect(result.evidence.some(item=>/drowning|डूब|ডুবে|rising|barchhe|badh/.test(item.quote))).toBe(true);
 });
 it.each(['This is a drill. People are drowning.','এটি মহড়া। আমরা ডুবে যাচ্ছি।','यह अभ्यास है। लोग डूब रहे हैं।','This is a prank. People are drowning.','Just kidding. People are drowning.'])('does not establish a real emergency from an active exercise/prank: %s',async text=>{
  const result=await runIntelligence({text},provider(text));
  expect(result.severity).toBeNull();expect(result.needs).toEqual([]);
 });
 it.each(['😭🆘','hlp plz watr risng','Need...','কোথায় জানি না','madad chahiye, jagah nahi pata'])('keeps incomplete, emoji and unrecognized wording unassessed: %s',async text=>{
  const result=await runIntelligence({text},provider(text));
  expect(result.reportedLocation).toBeNull();expect(result.affectedPeople).toBeNull();
  expect(result.severity).toBeNull();expect(result.flags).toContain('manual_verification_required');
 });
 it('withholds a misleading shared location and dedupe when needs describe independent places',async()=>{
  const text='Ward 4 school needs food. Ward 9 bridge has people trapped with water rising.';
  const result=await runIntelligence({text},provider(text,['en'],{reportedLocation:'Ward 4 school',evidence:[ev('Ward 4 school','reportedLocation'),ev('Ward 9 bridge','reportedLocation'),ev(text)],needs:[]}));
  expect(result.reportedLocation).toBeNull();expect(result.flags).toContain('multiple_incidents_require_review');
  expect(result.severity).toBe('S0');expect(result.duplicateCandidateIds).toEqual([]);
 });
 it.each([
  ['en','Ward 4 school needs food. Ward 9 bridge has people trapped with water rising.','Ward 4 school'],
  ['hi','वार्ड ४ स्कूल में खाना चाहिए। वार्ड ९ पुल पर लोग फँसे हैं, पानी बढ़ रहा है।','वार्ड ४ स्कूल'],
  ['bn','ওয়ার্ড ৪ স্কুলে খাবার দরকার। ওয়ার্ড ৯ সেতুতে আমরা আটকা, জল বাড়ছে।','ওয়ার্ড ৪ স্কুল'],
 ])('flags independently located statements in %s even if extraction omits the second place',async(language,text,place)=>{
  const result=await runIntelligence({text},provider(text,[language],{reportedLocation:place,evidence:[ev(place,'reportedLocation'),ev(text)]}));
  expect(result.reportedLocation).toBeNull();expect(result.flags).toContain('multiple_incidents_require_review');
  expect(result.severity).toBe('S0');
 });
 it('does not mistake repeated wording at one place for independent incidents',async()=>{
  const text='Ward 4 school needs food. WARD 4 SCHOOL needs a boat.';
  const result=await runIntelligence({text},provider(text,['en'],{reportedLocation:'Ward 4 school',evidence:[ev('Ward 4 school','reportedLocation'),ev('WARD 4 SCHOOL','reportedLocation'),ev(text)]}));
  expect(result.reportedLocation).toBe('Ward 4 school');expect(result.flags).not.toContain('multiple_incidents_require_review');
 });
 it('preserves contradiction evidence and never averages independently stated counts',async()=>{
  const text='Ward 4 school: 3 people need rescue. Another caller reports 7 people. No injuries. Someone is injured.';
  const result=await runIntelligence({text},provider(text,['en'],{affectedPeople:3,peopleText:'3 people',injuries:'No injuries',evidence:[ev('3 people','affectedPeople'),ev('No injuries','injuries'),ev(text)]}));
  expect(result.affectedPeople).toBeNull();expect(result.injuries).toBeNull();
  expect(result.flags).toEqual(expect.arrayContaining(['conflicting_people_evidence','conflicting_injury_evidence']));
 });
 it('keeps repeated calls independent and does not infer fields from emoji or a prior extraction',async()=>{
  await runIntelligence({text:'3 people trapped, water rising.'},provider('3 people trapped, water rising.'));
  const result=await runIntelligence({text:'😭'},provider('😭'));
  expect(result).toMatchObject({severity:null,affectedPeople:null,reportedLocation:null,needs:[]});
 });
});
