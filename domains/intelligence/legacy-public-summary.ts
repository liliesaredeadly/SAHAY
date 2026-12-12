import {z} from 'zod';
import {publicEvaluation} from './evaluation-record';

const count=z.number().int().nonnegative();
const rate=z.number().min(0).max(1).nullable();
const historicalSummary=z.object({
  dataset:z.string().max(500),samples:count,
  checks:z.array(z.object({name:z.string().max(200),passed:count,total:count})
    .refine(check=>check.passed<=check.total)).max(100),
  modelEvaluation:z.object({status:z.enum(['not_run','completed']),model:z.string().max(500).nullable(),accuracy:rate,hallucinationRate:rate})
    .refine(model=>model.status==='completed'||(model.model===null&&model.accuracy===null&&model.hallucinationRate===null)),
});

/** Keep the reference client's contract without forwarding arbitrary artifact data. */
export function legacyPublicSummary(text?:string):z.infer<typeof historicalSummary> {
  const unknown={dataset:'No validated evaluation recorded',samples:0,checks:[],
    modelEvaluation:{status:'not_run' as const,model:null,accuracy:null,hallucinationRate:null}};
  if(text===undefined||Buffer.byteLength(text)>1_000_000)return unknown;
  try {
    const parsed:unknown=JSON.parse(text);
    const current=publicEvaluation.safeParse(parsed);
    if(current.success)return {dataset:current.data.dataset.name,samples:current.data.dataset.samples,checks:[],
      // Field-specific current metrics do not establish either historical aggregate.
      modelEvaluation:{status:'completed',model:current.data.model??null,accuracy:null,hallucinationRate:null}};
    const historical=historicalSummary.safeParse(parsed);
    return historical.success?historical.data:unknown;
  }catch{return unknown;}
}
