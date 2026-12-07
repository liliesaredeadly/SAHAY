import {translationTargets, type ReportTranslations, type RegionCode} from '../domains/reporting/regions';
import type {Incident,Profile,NeedDomain,Urgency,Severity} from '../types/domain';
export const demoProfile:Profile={id:'demo-operator',displayName:'Demo operator',role:'operator'};
const now='2026-12-07T17:30:00.000Z';
// Handwritten reading examples, never reported as live model output.
const demoReadings: Record<number, {region: RegionCode | null; texts: ReportTranslations['texts']}> = {
  1: {region: 'WB', texts: {en: '8 people are trapped near the school. The water is rising. A boat is needed.', hi: 'स्कूल के पास 8 लोग फँसे हैं। पानी बढ़ रहा है। नाव चाहिए।', bn: 'স্কুলের কাছে 8 জন আটকে আছেন। জল বাড়ছে। নৌকা দরকার।'}},
  2: {region: 'WB', texts: {en: 'We need food and drinking water at the Salt Lake shelter.', hi: 'सॉल्ट लेक आश्रय स्थल पर हमें खाना और पीने का पानी चाहिए।', bn: 'সল্ট লেক আশ্রয়কেন্দ্রে আমাদের খাবার আর পানীয় জল দরকার।'}},
  3: {region: 'WB', texts: {en: 'One person bleeding near the market. Medical help needed.', hi: 'बाज़ार के पास एक व्यक्ति का खून बह रहा है। चिकित्सा सहायता चाहिए।', bn: 'বাজারের কাছে একজনের রক্তপাত হচ্ছে। চিকিৎসা সহায়তা দরকার।'}},
  4: {region: 'MH', texts: {en: 'A tree has fallen near the Pune intersection and the road is blocked.', hi: 'पुणे के चौराहे के पास पेड़ गिर गया है और सड़क बंद है।', mr: 'पुण्यातील चौकाजवळ झाड पडले आहे आणि रस्ता बंद आहे.'}},
  5: {region: null, texts: {en: 'Please help, water everywhere 😭', hi: 'मदद कीजिए, हर तरफ पानी है 😭'}},
  6: {region: 'WB', texts: {en: 'Need temporary shelter near the community hall in Dum Dum.', hi: 'दम दम के सामुदायिक भवन के पास अस्थायी आश्रय चाहिए।', bn: 'দমদমের কমিউনিটি হলের কাছে অস্থায়ী আশ্রয় দরকার।'}},
};
function incident(index:number,text:string,location:string|null,severity:Severity|null,needs:Array<[NeedDomain,Urgency,string]>,verified=false):Incident{
 const id=`${String(index).padStart(8,'0')}-0000-4000-8000-${String(index).padStart(12,'0')}`;
 const reading=demoReadings[index];
 const {region,regionalLanguage}=translationTargets({region:reading.region});
 const translations:ReportTranslations={region,regionalLanguage,texts:reading.texts,provenance:'fixture'};
 return {id,title:['Water rising near school','Drinking water request','Medical assistance requested','Blocked road','Location needed','Shelter assistance'][index-1],disasterDomain:index===4?'infrastructure':'flood',severity,verificationStatus:verified?'confirmed':'needs_verification',status:'active',reportedLocation:location,locationVerified:verified,latitude:verified?22.594: null,longitude:verified?88.365:null,affectedPeople:index===1?8:null,injuries:index===3?'One person reportedly bleeding':null,confidence:index===5?0.28:0.84,explanation:index===1?'Synthetic fixture: source reports people trapped with rising water. Immediate human review required.':'Synthetic fixture: priority reflects the stated request. Verify before action.',flags:location?['synthetic_fixture']:['synthetic_fixture','location_missing'],needs:needs.map(([domain,urgency,title],n)=>({id:`demo-need-${index}-${n}`,incidentId:id,domain,urgency,title,confidence:0.84,explanation:`Synthetic source request: ${title}`,evidence:[{field:domain,quote:text,source:'text',atSeconds:null}],status:'OPEN',version:1,updatedAt:now,resolutionNotes:null})),reports:[{id:`demo-report-${index}`,incidentId:id,region,translations,originalText:text,reportedLocation:location,createdAt:now,channel:'simulation',processingStatus:'ready',language:index===1?['hi','en']:index===2?['bn-Latn']:index===4?['mr']:['en'],normalizedText:null,media:[],error:null}],suggestions:needs.map(([domain,urgency,title],n)=>({id:`demo-suggestion-${index}-${n}`,needDomain:domain,urgency,resource:title,rationale:'Demonstration guidance only. Team availability is unknown; operator approval required.'})),evidence:[{field:'request',quote:text,source:'text',atSeconds:null}],duplicateCandidateIds:[],createdAt:new Date(Date.parse(now)-index*120000).toISOString(),updatedAt:now,version:1};
}
export const demoIncidents:Incident[]=[
 incident(1,'School ke paas 8 log phanse hain, paani badh raha hai. Boat chahiye.','Bally school, Howrah','S0',[['rescue_evacuation','U0','Rescue support'],['life_safety','U0','Immediate safety assessment']]),
 incident(2,'Amader khabar aar drinking water dorkar, Salt Lake shelter.','Salt Lake shelter','S2',[['food_water','U2','Food and drinking water']],true),
 incident(3,'One person bleeding near the market. Medical help needed.','Bally market','S1',[['medical','U1','Medical assistance']]),
 incident(4,'पुण्यातील चौकाजवळ झाड पडले आहे आणि रस्ता बंद आहे.','Pune, Maharashtra','S3',[['utilities','U3','Access restoration assessment']]),
 incident(5,'help pls water everywhere 😭',null,null,[]),
 incident(6,'Need temporary shelter near the community hall in Dum Dum.','Dum Dum community hall','S2',[['shelter','U2','Temporary shelter']]),
];
