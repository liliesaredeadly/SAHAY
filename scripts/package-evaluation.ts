import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {publicEvaluation} from '../domains/intelligence/evaluation-record';
export async function packageEvaluation(input='eval/results.json',directory='.runtime-eval') {
 const target=join(directory,'results.json');
 if(resolve(input)===resolve(target))throw Error('Evaluation input and output must be separate.');
 await mkdir(directory,{recursive:true});await rm(target,{force:true});
 let text:string;
 try{text=await readFile(input,'utf8');}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error;}
 if(Buffer.byteLength(text)>1_000_000)throw Error('Evaluation artifact exceeds the public metadata limit.');
 const record=publicEvaluation.parse(JSON.parse(text));
 await writeFile(target,JSON.stringify(record)+'\n',{flag:'wx'});
 return true;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 await packageEvaluation().then(present=>console.log(present?'Packaged validated public evaluation metadata.':'No evaluation recorded; runtime will report not evaluated.'))
   .catch(()=>{console.error('Public evaluation metadata could not be validated; no evaluation artifact was packaged.');process.exitCode=1;});
}
