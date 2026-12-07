import {result} from '../../../lib/security/http';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
const metric=z.number().min(0).max(1).nullable();
const evaluation=z.object({status:z.literal('evaluated'),dataset:z.object({name:z.string(),version:z.string(),samples:z.number().int().positive(),provenance:z.string()}),metrics:z.object({extractionAccuracy:metric,classificationAccuracy:metric,urgencyAccuracy:metric,verificationRate:metric,duplicatePrecision:metric,duplicateRecall:metric,unsupportedClaimRate:metric}),note:z.string()});
export async function GET(){try{const checked=evaluation.parse(JSON.parse(await readFile('eval/results.json','utf8')));return result(checked);}catch{return result({status:'not_evaluated',dataset:null,metrics:{extractionAccuracy:null,classificationAccuracy:null,urgencyAccuracy:null,verificationRate:null,duplicatePrecision:null,duplicateRecall:null,unsupportedClaimRate:null},note:'Not evaluated yet. Synthetic development fixtures test safeguards; they are not an independently labelled accuracy benchmark.'});}}
