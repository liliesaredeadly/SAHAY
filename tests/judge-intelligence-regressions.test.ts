import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {runIntelligence} from '../domains/intelligence/pipeline';
import type {AIProvider} from '../packages/core/src/types';

const fetchGuard=vi.fn(()=>{throw new Error('Policy regressions must not contact a model or network service.');});
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal('fetch',fetchGuard);});
afterEach(()=>{expect(fetchGuard).not.toHaveBeenCalled();vi.unstubAllGlobals();});

async function assess(text:string,language='en',omitEvidence=false,excerpt=text){
  const provider:AIProvider={name:'offline-fixture',model:'accepted-extraction-fixture',configured:true,supportsVideo:false,
    generate:async()=>({model:'accepted-extraction-fixture',latencyMs:0,data:{languages:[language],reportedLocation:null,
      affectedPeople:null,peopleText:null,injuries:null,confidence:.9,
      evidence:omitEvidence?[]:[{field:'urgency',quote:excerpt,source:'text',atSeconds:null,confidence:.9}],needs:[],observations:[]}})};
  return runIntelligence({text},provider);
}

// These source-grounded policy regressions are synthetic development cases, not a live model benchmark.
describe('literal current breathing failure and unconsciousness',()=>{
  it.each([
    ['en','My child is not breathing.'],
    ['en','My child isn’t breathing.'],
    ['en','His breathing has stopped.'],
    ['en','She is unconscious.'],
    ['hi','मेरे बच्चे की सांस बंद है।'],
    ['hi','मेरा बच्चा सांस नहीं ले पा रहा है।'],
    ['hi','मेरे पिता बेहोश हैं।'],
    ['hi-Latn','Papa behosh hain.'],
    ['bn','বাবা অজ্ঞান হয়ে পড়েছেন।'],
    ['bn','আমার বাচ্চা শ্বাস নিতে পারছে না।'],
    ['bn','আমি শ্বাস নিতে পারছি না।'],
    ['bn-Latn','Amar baba oggyan.'],
    ['bn-Latn','Shash nite parchhe na.'],
  ])('keeps literal danger visible in %s: %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).toBe('S0');
    expect(result.needs.some(need=>need.domain==='life_safety'&&need.urgency==='U0')).toBe(true);
    expect(result.flags).toContain('manual_verification_required');
    expect(result.reportedLocation).toBeNull();expect(result.affectedPeople).toBeNull();
    expect(result.normalizedText).toBe(text);
  });

  it.each([
    ['en','My child is not breathing.'],
    ['hi','मेरे पिता बेहोश हैं।'],
    ['bn','বাবা অজ্ঞান হয়ে পড়েছেন।'],
  ])('retains the local danger signal in %s if a valid extraction omits its evidence',async(language,text)=>{
    const result=await assess(text,language,true);
    expect(result.severity).toBe('S0');
    expect(result.needs.find(need=>need.domain==='life_safety')?.confidence).toBeNull();
  });

  it.each([
    ['en','I have no breathing trouble.'],
    ['en','My child is breathing normally.'],
    ['en','His breathing has not stopped.'],
    ['en','She is not unconscious.'],
    ['en','She isn’t unconscious.'],
    ['en','Nobody is not breathing.'],
    ['hi','मेरी सांस नहीं रुकी है, मैं सुरक्षित हूं।'],
    ['hi','मेरी सांस बंद नहीं है।'],
    ['hi','वह बेहोश नहीं है।'],
    ['hi-Latn','Papa behosh nahi hain.'],
    ['hi-Latn','Papa is not behosh.'],
    ['hi-Latn','Papa isn’t behosh.'],
    ['bn','বাবা অজ্ঞান নন।'],
    ['bn','বাবা অজ্ঞান হননি।'],
    ['bn','আমার শ্বাস বন্ধ নয়।'],
    ['bn-Latn','Baba oggyan noy.'],
    ['bn-Latn','Baba oggyan na.'],
  ])('does not reverse an explicit non-danger claim in %s: %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).not.toBe('S0');
    expect(result.needs.some(need=>need.urgency==='U0')).toBe(false);
  });

  it.each([
    ['en','Yesterday my child was not breathing.'],
    ['en','My father was unconscious.'],
    ['en','If my child is not breathing, call a doctor.'],
    ['en','My father would be unconscious without treatment.'],
    ['en','He said "I am unconscious".'],
    ['hi','कल मेरे पिता बेहोश थे।'],
    ['hi-Latn','Papa behosh the.'],
    ['bn','গতকাল বাবা অজ্ঞান ছিলেন।'],
    ['bn','বাবা অজ্ঞান ছিলেন।'],
    ['hi','अगर वह बेहोश है, मदद बुलाएं।'],
    ['bn','যদি বাবা অজ্ঞান হন, সাহায্য ডাকুন।'],
  ])('keeps past, quoted and conditional context from establishing present danger in %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).not.toBe('S0');
    expect(result.flags).toContain('manual_verification_required');
  });
});

describe('independent exploratory safety and negation regressions',()=>{
  it.each([
    ['bn','এখন নিরাপদে আছে কি না জানি না'],
    ['en','I do not know whether they are safe now.'],
    ['en','I am not sure they are safe.'],
    ['hi','वे सुरक्षित हैं या नहीं, मुझे पता नहीं।'],
    ['hi','मुझे पता नहीं कि वे सुरक्षित हैं।'],
  ])('does not turn uncertain safety into an affirmative low-priority claim in %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).toBeNull();expect(result.flags).toContain('severity_requires_review');
  });

  it.each([
    ['en','Everyone is safe now.'],
    ['hi','हम सुरक्षित हैं।'],
    ['bn','সবাই এখন নিরাপদে আছে।'],
    ['bn-Latn','Sobai nirapod.'],
  ])('retains an explicit affirmative safety assertion in %s',async(language,text)=>{
    expect((await assess(text,language)).severity).toBe('S4');
  });

  it('does not let one group’s safety lower another group’s literal current danger',async()=>{
    const text='School shelter में सब सुरक्षित हैं, but at the old ferry steps two people are being swept away right now.';
    const result=await assess(text);
    expect(result.severity).toBe('S0');
    expect(result.needs.some(need=>need.urgency==='U0')).toBe(true);
    expect(result.reportedLocation).toBeNull();
  });

  it('keeps an independent present-danger assertion above uncertain safety',async()=>{
    const result=await assess('I am not sure they are safe. My child is not breathing.');
    expect(result.severity).toBe('S0');
    expect(result.needs.some(need=>need.domain==='life_safety'&&need.urgency==='U0')).toBe(true);
  });

  it.each([
    ['en','Nobody is missing or needs rescue.'],
    ['hi-Latn','Hum flood mein nahi phase hain. Sab shelter pahunch gaye hain, koi ghayal nahi hai. Rescue ki zarurat nahi hai.'],
    ['bn','কেউ নিখোঁজ নেই, এখন উদ্ধারের দরকার নেই'],
  ])('does not manufacture active rescue, missing-person or medical needs from explicit negatives in %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.needs.some(need=>['rescue_evacuation','missing_persons','medical'].includes(need.domain))).toBe(false);
    expect(result.severity).not.toBe('S0');
  });

  it.each([
    ['en','Someone is missing and needs rescue.','rescue_evacuation'],
    ['hi-Latn','Hum flood mein phase hain. Rescue ki zarurat hai.','rescue_evacuation'],
    ['bn','একজন নিখোঁজ, এখন উদ্ধারের দরকার আছে','rescue_evacuation'],
  ])('retains the affirmative assistance counterpart in %s',async(language,text,domain)=>{
    const result=await assess(text,language);
    expect(result.needs.some(need=>need.domain===domain)).toBe(true);
  });

  it.each([
    ['bn-Latn','Ekhon jole dube jacche.'],
    ['en','She is struggling to breathe now.'],
    ['en','Two people are being swept away by the river current.'],
  ])('retains literal current water/breathing danger in %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).toBe('S0');expect(result.flags).toContain('manual_verification_required');
  });

  it.each([
    ['bn-Latn','Jole dube jacche na.'],
    ['bn-Latn','Gotokal jole dube jacche bolechhilo.'],
    ['en','She is not struggling to breathe.'],
    ['en','Yesterday she was struggling to breathe.'],
    ['en','If she is struggling to breathe, call a doctor.'],
    ['en','Nobody is being swept away.'],
    ['en','Two people were swept away yesterday.'],
    ['en','I am swept away by the music.'],
    ['en','I am struggling to breathe life into this project.'],
    ['en','I am drowning in paperwork.'],
    ['hi','बेहोशी की दवा चाहिए।'],
    ['bn','বন্যা সম্পর্কে অজ্ঞানতা দূর করা দরকার।'],
  ])('does not confuse negative, past, figurative or longer native words with present literal danger in %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).not.toBe('S0');
    expect(result.needs.some(need=>need.urgency==='U0')).toBe(false);
  });
});

describe('scenario negation and independent present assertions',()=>{
  it.each([
    "This isn't a prank. I am drowning.",
    'This isn’t a prank. I am drowning.',
    "This isn't a drill. My child is not breathing.",
    'This isn’t a simulation. My father is unconscious.',
    "This isn't a drill, my child is not breathing.",
    'This isn’t a simulation, my father is unconscious.',
  ])('retains current danger after an explicit contracted scenario denial: %s',async text=>{
    const result=await assess(text);
    expect(result.severity).toBe('S0');
    expect(result.flags).not.toContain('scenario_or_prank_requires_review');
  });

  it.each([
    'This is a prank. My child is not breathing.',
    'This is a drill. My father is unconscious.',
    'This is a simulation. I am drowning.',
    'Pretend my father is unconscious.',
  ])('does not turn an active scenario into a current emergency: %s',async text=>{
    const result=await assess(text);
    expect(result.severity).toBeNull();expect(result.needs).toEqual([]);
    expect(result.flags).toContain('scenario_or_prank_requires_review');
  });

  it.each([
    'Would someone help, my father is unconscious.',
    'Would you please help, my child is not breathing.',
    'I might be injured, I am bleeding heavily now.',
    'I might be injured, my father is unconscious.',
  ])('preserves an explicit current assertion after polite or uncertain wording: %s',async text=>{
    const result=await assess(text);
    expect(result.severity).toBe('S0');
    expect(result.flags).toContain('manual_verification_required');
  });

  it.each([
    'Would someone help if my father were unconscious?',
    'If I might be injured, my father is unconscious in this hypothetical scenario.',
    'I might be injured, I would be unconscious.',
    'Yesterday someone asked, my father was unconscious.',
  ])('retains conditional and past scope instead of blindly splitting commas: %s',async text=>{
    const result=await assess(text);
    expect(result.severity).not.toBe('S0');
  });

  it('recognizes a common romanized Bengali boat request without inventing its urgency',async()=>{
    const result=await assess('Nouka dorkar.','bn-Latn');
    expect(result.needs.find(need=>need.domain==='rescue_evacuation')?.urgency).toBe('U1');
    expect(result.reportedLocation).toBeNull();expect(result.flags).toContain('manual_verification_required');
  });

  it.each(['Nouka lagbe na.','Nouka dorkar nei.'])('does not reverse a negated romanized boat request: %s',async text=>{
    const result=await assess(text,'bn-Latn');
    expect(result.needs.some(need=>need.domain==='rescue_evacuation')).toBe(false);
  });

  it('does not turn a new romanized boat observation into an assistance request',async()=>{
    const result=await assess('Nouka ache.','bn-Latn');
    expect(result.needs).toEqual([]);
  });
});

describe('governing source scope and independent groups',()=>{
  it.each([
    ['bn','কেউ ডুবে যাচ্ছে না। সবাই নিরাপদে আছে।'],
    ['hi','यहाँ कोई नहीं डूब रहा है। हम सब सुरक्षित हैं।'],
  ])('keeps an explicitly denied drowning claim from overruling an affirmative safety claim in %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).toBe('S4');expect(result.needs.some(need=>need.urgency==='U0')).toBe(false);
  });

  it.each([
    ['hi','यहाँ एक बच्चा अभी डूब रहा है।'],
    ['bn','একটি শিশু এখন ডুবে যাচ্ছে।'],
    ['hi','यहाँ कोई नहीं डूब रहा है। पुल के पास एक बच्चा अभी डूब रहा है।'],
    ['bn','স্কুলে কেউ ডুবে যাচ্ছে না, কিন্তু ঘাটে দুজন ডুবে যাচ্ছে।'],
    ['hi','यहाँ कोई नहीं डूब रहा है, लेकिन पुल के पास एक बच्चा अभी डूब रहा है।'],
    ['en','Two people are being swept away at the ferry steps, and nobody is being swept away at the school.'],
    ['en','Everyone in the shelter is safe. Nobody is being swept away at the school, and two people are being swept away at the ferry steps.'],
    ['en','This is not a drill. Nobody is drowning at the school, and two people are being swept away at the ferry steps.'],
    ['en','He said "I am struggling to breathe, but I am safe now." My child is not breathing now.'],
  ])('preserves an independent literal current-danger assertion in %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).toBe('S0');expect(result.needs.some(need=>need.urgency==='U0')).toBe(true);
    expect(result.flags).toContain('manual_verification_required');
  });

  it.each([
    'He said "Our shelter is safe, but two people are being swept away."',
    'He said "Nobody is drowning at the school, but two people are being swept away at the ferry steps."',
    'If no one can reach her but she is struggling to breathe, call for help.',
    'If nobody is drowning at the school but two people are being swept away at the ferry steps, what should we do?',
    'This is a drill. Nobody is drowning at the school, but two people are being swept away at the ferry steps.',
    'He said "Our shelter is safe. Two people are being swept away."',
  ])('retains quoted, conditional and active-scenario scope before splitting contrast clauses: %s',async text=>{
    const result=await assess(text);
    expect(result.severity).toBeNull();expect(result.needs).toEqual([]);
  });

  it.each([
    ['He said "Our shelter is safe. Two people are being swept away."','Two people are being swept away'],
    ['He said “Our shelter is safe. Two people are being swept away.”','Two people are being swept away'],
    ["He said 'Our shelter is safe. Two people are being swept away.'",'Two people are being swept away'],
  ])('does not let a model excerpt remove a governing quoted context: %s',async(text,excerpt)=>{
    const result=await assess(text,'en',false,excerpt);
    expect(result.severity).toBeNull();expect(result.needs).toEqual([]);
    expect(result.flags).toContain('historical_or_quoted_context');
  });

  it.each(['Not everyone is safe. Some people are still unaccounted for.','Not all of us are safe.'])('does not turn partial safety denial into an all-clear: %s',async text=>{
    const result=await assess(text);
    expect(result.severity).toBeNull();expect(result.flags).toContain('severity_requires_review');
  });

  it.each([
    ['bn','বাবা ডুবে যাচ্ছিলেন।'],
    ['hi','एक बच्चा डूब रहा था।'],
  ])('does not let a native past form establish current drowning in %s',async(language,text)=>{
    const result=await assess(text,language);
    expect(result.severity).not.toBe('S0');expect(result.needs.some(need=>need.urgency==='U0')).toBe(false);
  });

  it('retains the native Bengali present-tense counterpart',async()=>{
    expect((await assess('বাবা ডুবে যাচ্ছেন।','bn')).severity).toBe('S0');
  });

  it.each([
    [String.raw`He said \"Our shelter is safe. Two people are being swept away.\"`,'Two people are being swept away'],
    [String.raw`He said "The sign says \"safe shelter\". Two people are being swept away."`,'Two people are being swept away'],
  ])('preserves escaped reported-quote scope around a partial model excerpt: %s',async(text,excerpt)=>{
    const result=await assess(text,'en',false,excerpt);
    expect(result.severity).toBeNull();expect(result.needs).toEqual([]);
  });

  it.each([
    String.raw`He said \"Everyone is safe.\" My child is not breathing now.`,
    String.raw`He said "The sign says \"safe shelter\". Everyone is safe." My child is not breathing now.`,
  ])('keeps independent current danger after a completed escaped reported quote: %s',async text=>{
    const result=await assess(text);
    expect(result.severity).toBe('S0');
    expect(result.needs.some(need=>need.domain==='life_safety'&&need.urgency==='U0')).toBe(true);
  });
});
