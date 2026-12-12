import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {evidenceContexts} from '../packages/core/src/schema';
import {runPipeline} from '../packages/core/src/pipeline';
import type {AIProvider} from '../packages/core/src/types';
import {spawnSync} from 'node:child_process';

const fetchGuard=vi.fn(()=>{throw new Error('Source-context regressions must stay offline.');});
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal('fetch',fetchGuard);});
afterEach(()=>{expect(fetchGuard).not.toHaveBeenCalled();vi.unstubAllGlobals();});
const fixture=(quote:string):AIProvider=>({name:'offline-fixture',model:'source-context-fixture',configured:true,supportsVideo:false,
  generate:async()=>({model:'source-context-fixture',latencyMs:0,data:{languages:['en'],location:null,people:null,
    peopleText:null,injuries:null,resources:null,urgency:'unassessed',confidence:.9,reason:'',
    evidence:[{field:'urgency',quote}],observations:[]}})});

describe('exact surrounding source spans',()=>{
  it.each([
    'He said "The shelter is safe. People are trapped with water rising."',
    'He said “The shelter is safe. People are trapped with water rising.”',
    "He said 'The shelter is safe. People are trapped with water rising.'",
  ])('keeps the reporting scope when an excerpt follows punctuation inside a quote: %s',source=>{
    const contexts=evidenceContexts(source,'People are trapped with water rising');
    expect(contexts).toHaveLength(1);expect(contexts[0]).toContain('He said');
    expect(source.includes(contexts[0]!)).toBe(true);
  });

  it('preserves independent occurrences of a repeated excerpt',()=>{
    const source='Yesterday people trapped with water rising. Today people trapped with water rising.';
    const contexts=evidenceContexts(source,'people trapped with water rising');
    expect(contexts).toHaveLength(2);
    expect(contexts[0]).toContain('Yesterday');expect(contexts[1]).toContain('Today');
    expect(contexts.every(context=>source.includes(context))).toBe(true);
  });

  it('keeps exact contexts for many repeated short clauses',()=>{
    const source=Array.from({length:2000},()=> 'x.').join(' ');
    const contexts=evidenceContexts(source,'x');
    expect(contexts).toHaveLength(2000);
    expect(contexts.every(context=>context.trim()==='x')).toBe(true);
  });

  it.each([
    ['. help.','.'],
    ['! Help!','!'],
    ['; help;',';'],
  ])('keeps the provided excerpt inside every exact context even at a leading separator: %s',(source,quote)=>{
    const contexts=evidenceContexts(source,quote);
    expect(contexts).toHaveLength(2);
    expect(contexts.every(context=>context.includes(quote)&&source.includes(context))).toBe(true);
  });

  it('does not attach a completed quote to an independent outside assertion',()=>{
    const source='He said "We are safe now." People are trapped with water rising.';
    const contexts=evidenceContexts(source,'People are trapped with water rising');
    expect(contexts).toHaveLength(1);expect(contexts[0]).not.toContain('He said');
    expect(source.includes(contexts[0]!)).toBe(true);
  });

  it('returns no contexts for an excerpt absent from the original source',()=>{
    expect(evidenceContexts('Please help.','Two people are trapped.')).toEqual([]);
  });

  it('keeps contractions from starting a reported quotation',()=>{
    const contexts=evidenceContexts("I can't breathe. People are trapped with water rising.",'People are trapped with water rising');
    expect(contexts).toHaveLength(1);expect(contexts[0]).not.toContain("can't");
  });

  it('keeps an unclosed reported quotation scoped through its later punctuation',()=>{
    const source='He said "We are safe. People are trapped with water rising.';
    expect(evidenceContexts(source,'People are trapped with water rising')[0]).toContain('He said');
  });

  it('rejects blank excerpts without a non-advancing search loop',()=>{
    // A subprocess timeout bounds this regression even if an empty-quote loop is reintroduced.
    const schemaUrl=new URL('../packages/core/src/schema.ts',import.meta.url).href;
    const script=`const {evidenceContexts}=await import(${JSON.stringify(schemaUrl)});for(const quote of ['', ' ', '\\n']){if(evidenceContexts('Please help.',quote).length)process.exit(1)}process.stdout.write('blank-excerpts-rejected')`;
    const result=spawnSync(process.execPath,['--import','tsx','--input-type=module','--eval',script],{encoding:'utf8',timeout:10000,windowsHide:true});
    expect(result.error).toBeUndefined();expect(result.status).toBe(0);
    expect(result.stdout).toBe('blank-excerpts-rejected');
  },15000);
});

describe('legacy pipeline governing context',()=>{
  it.each([
    'He said "Our shelter is safe, but people are trapped with water rising."',
    'He said "Our shelter is safe. People are trapped with water rising."',
    'If nobody needs help but people are trapped with water rising, call an operator.',
  ])('withholds current priority from a quoted or conditional assertion: %s',async message=>{
    const result=await runPipeline({message},fixture(message));
    expect(result.priority).toBe('unassessed');
    expect(result.flags).toContain('historical_or_quoted_context');
  });

  it.each([
    'Our shelter is safe, but people are trapped with water rising.',
    'He said "Our shelter is safe." People are trapped with water rising now.',
  ])('keeps a supported independent current-danger assertion: %s',async message=>{
    expect((await runPipeline({message},fixture(message))).priority).toBe('critical');
  });

  it.each([
    [String.raw`He said \"Our shelter is safe. People are trapped with water rising.\"`,'People are trapped with water rising'],
    [String.raw`He said "The sign says \"safe shelter\". People are trapped with water rising."`,'People are trapped with water rising'],
  ])('retains escaped reported-quote scope around an excerpt: %s',async(message,quote)=>{
    expect((await runPipeline({message},fixture(quote))).priority).toBe('unassessed');
  });

  it.each([
    String.raw`He said \"Everyone is safe.\" People are trapped with water rising now.`,
    String.raw`He said "The sign says \"safe shelter\". Everyone is safe." People are trapped with water rising now.`,
  ])('retains independent current danger after a completed escaped quote: %s',async message=>{
    expect((await runPipeline({message},fixture(message))).priority).toBe('critical');
  });
});
