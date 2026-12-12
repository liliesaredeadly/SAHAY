import {mkdir,mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it} from 'vitest';
import {packageEvaluation} from '../scripts/package-evaluation';
import {GET as readPublicEvaluation} from '../app/api/trust/route';
const record={status:'evaluated',dataset:{name:'Synthetic fixture',version:'fixture',samples:1,provenance:'Synthetic only'},note:'Policy fixture, not model accuracy.',
 metrics:{extractionAccuracy:null,classificationAccuracy:null,urgencyAccuracy:null,verificationRate:null,duplicatePrecision:null,duplicateRecall:null,unsupportedClaimRate:null}};
it('packages only validated public fields and keeps absent evaluations absent',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sahay-evaluation-fixture-'));
 try{
  const input=join(directory,'input.json'),output=join(directory,'runtime');
  expect(await packageEvaluation(input,output)).toBe(false);
  await writeFile(input,JSON.stringify({...record,source:'PRIVATE EXTRA FIELD',dataset:{...record.dataset,source:'PRIVATE EXTRA FIELD'}}));
  expect(await packageEvaluation(input,output)).toBe(true);
  expect(await readFile(join(output,'results.json'),'utf8')).not.toContain('PRIVATE EXTRA FIELD');
  await writeFile(input,'{"status":"evaluated"}');
  await expect(packageEvaluation(input,output)).rejects.toThrow();
 }finally{await rm(directory,{recursive:true,force:true});}
});

it('serves the packaged checkpoint after the source changes, without reading the raw evaluation input',async()=>{
 const original=process.cwd(),directory=await mkdtemp(join(tmpdir(),'sahay-runtime-evaluation-'));
 try{
  await mkdir(join(directory,'eval'));
  const input=join(directory,'eval','results.json');
  await writeFile(input,JSON.stringify(record));
  await packageEvaluation(input,join(directory,'.runtime-eval'));
  await writeFile(input,'PRIVATE INVALID SOURCE AFTER PACKAGING');
  process.chdir(directory);
  const response=await readPublicEvaluation();
  const body=await response.json();
  expect(body.status).toBe('evaluated');
  expect(body.dataset).toEqual(record.dataset);
  expect(JSON.stringify(body)).not.toContain('PRIVATE');
 }finally{process.chdir(original);await rm(directory,{recursive:true,force:true});}
});

it('does not claim an evaluation exists when only an unpackaged source is present',async()=>{
 const original=process.cwd(),directory=await mkdtemp(join(tmpdir(),'sahay-unpackaged-evaluation-'));
 try{
  await mkdir(join(directory,'eval'));
  await writeFile(join(directory,'eval','results.json'),JSON.stringify(record));
  process.chdir(directory);
  const body=await (await readPublicEvaluation()).json();
  expect(body.status).toBe('not_evaluated');
  expect(body.dataset).toBeNull();
  expect(Object.values(body.metrics).every(value=>value===null)).toBe(true);
 }finally{process.chdir(original);await rm(directory,{recursive:true,force:true});}
});
