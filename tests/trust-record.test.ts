import {afterEach,expect,it,vi} from 'vitest';
import {GET} from '../app/api/trust/route';
import {readFile} from 'node:fs/promises';
vi.mock('node:fs/promises',()=>({readFile:vi.fn()}));
afterEach(()=>vi.resetAllMocks());
const metrics={extractionAccuracy:.8,classificationAccuracy:.5,urgencyAccuracy:.5,verificationRate:1,duplicatePrecision:null,duplicateRecall:null,unsupportedClaimRate:null};
const base={status:'evaluated',dataset:{name:'Development fixtures',version:'test',samples:2,provenance:'Synthetic fixtures'},metrics,note:'Fixture run'};
it('retains measured cohorts, timings and model provenance',async()=>{
  vi.mocked(readFile).mockResolvedValue(JSON.stringify({...base,provider:'gemini',model:'test',metrics:{...metrics,priorityAgreement:.5,criticalMissRate:null,processingP95Ms:4200},denominators:{priorityAgreement:2,criticalMissRate:0,processingP95Ms:2}}));
  expect(await (await GET()).json()).toMatchObject({status:'evaluated',model:'test',metrics:{criticalMissRate:null,processingP95Ms:4200},denominators:{criticalMissRate:0,processingP95Ms:2}});
});
it('preserves historical measured results without supplying new measurements',async()=>{
  vi.mocked(readFile).mockResolvedValue(JSON.stringify(base));
  const data=await (await GET()).json();
  expect(data.metrics).toEqual(metrics);
  expect(data.denominators).toBeUndefined();
});
it('distinguishes absent and invalid evaluation records',async()=>{
  vi.mocked(readFile).mockRejectedValueOnce(Object.assign(Error(),{code:'ENOENT'})).mockResolvedValueOnce('invalid');
  expect(await (await GET()).json()).toMatchObject({status:'not_evaluated',metrics:{priorityAgreement:null}});
  expect(await (await GET()).json()).toMatchObject({status:'unavailable',metrics:{criticalMissRate:null}});
});

it('retains separately measured fact recall and immediate misses without inventing historical values',async()=>{
  vi.mocked(readFile).mockResolvedValue(JSON.stringify({...base,measurementVersion:'2.0.0',
    metrics:{...metrics,nonNullFactRecall:.5,immediateDangerMissRate:1},
    denominators:{nonNullFactRecall:6,immediateDangerMissRate:2}}));
  expect(await (await GET()).json()).toMatchObject({status:'evaluated',measurementVersion:'2.0.0',
    metrics:{nonNullFactRecall:.5,immediateDangerMissRate:1},denominators:{nonNullFactRecall:6,immediateDangerMissRate:2}});
});
