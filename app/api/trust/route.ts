import {readFile} from 'node:fs/promises';
import {result} from '../../../lib/security/http';
import type {EvaluationRecord} from '../../../domains/intelligence/evaluation';
import {publicEvaluation,metricShape} from '../../../domains/intelligence/evaluation-record';
export async function GET() {
  try { return result(publicEvaluation.parse(JSON.parse(await readFile('.runtime-eval/results.json','utf8')))); }
  catch (error) {
    const missing = (error as NodeJS.ErrnoException)?.code === 'ENOENT';
    return result({
      status:missing ? 'not_evaluated' : 'unavailable', dataset:null,
      metrics:Object.fromEntries(Object.keys(metricShape).map(key=>[key,null])),
      note:missing ? 'No model evaluation has been recorded. The development set uses synthetic reports.' : 'The recorded evaluation could not be read or validated.',
    } satisfies EvaluationRecord);
  }
}
