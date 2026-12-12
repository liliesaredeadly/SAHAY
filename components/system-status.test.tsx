// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {SystemStatus} from './system-status';

const {request,context}=vi.hoisted(()=>({request:vi.fn(),context:{demo:false}}));
vi.mock('./workspace-provider',()=>({useWorkspace:()=>context}));
vi.mock('../hooks/api',async load=>({...await load<typeof import('../hooks/api')>(),request}));
const job={id:'87414b7a-b2de-455a-b0d2-c4f8f3962524',incidentId:'abed1662-5937-40de-9b06-c32f30613c1e',
 generation:3,runAttempt:3,updatedAt:'2026-12-10T08:00:00Z'};
const sample={observedAt:job.updatedAt,queue:{failed:1},workers:0,configuredWorkers:0,lastPulse:null,completed:0,
 failed:1,reclaimed:2,recovered:0,recoverySample:1,assessments:1,fallbacks:1,p95Millis:null,inferenceP95Millis:null,reservedCalls:2,
 reviewed:0,agreed:0,reviewedCritical:0,missedCritical:0,falseEscalations:0,deadLetters:[job],events:[]};
beforeEach(()=>{request.mockReset();context.demo=false;});
afterEach(cleanup);

it('submits the observed failed generation, then loads its updated queue state',async()=>{
 request.mockResolvedValueOnce(sample).mockResolvedValueOnce({accepted:true}).mockResolvedValueOnce({...sample,queue:{pending:1},deadLetters:[]});
 render(<SystemStatus/>);
 fireEvent.click(await screen.findByRole('button',{name:'Retry job'}));
 await screen.findByText('No reports are waiting in the dead-letter queue.');
 expect(request).toHaveBeenCalledWith('/api/system',{method:'POST',body:JSON.stringify({jobId:job.id,generation:3})});
 expect(screen.getByRole('status')).toHaveTextContent('queued for another processing attempt');
});
it('keeps the dated last reading visible and labels an unsuccessful refresh',async()=>{
 request.mockResolvedValueOnce(sample).mockRejectedValueOnce(new Error('Temporarily unavailable'));
 render(<SystemStatus/>);
 await screen.findByRole('heading',{name:'Failed jobs'});
 fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('last successful reading');
 expect(screen.getByText(/No worker heartbeat in the past 90 seconds/)).toBeVisible();
});
it('never fetches operational telemetry in a synthetic demo',async()=>{
 context.demo=true;
 render(<SystemStatus/>);
 expect(screen.getByRole('heading',{name:'Synthetic demo'})).toBeVisible();
 await waitFor(()=>expect(request).not.toHaveBeenCalled());
});
it('shows the observed exhausted budget and unknown unchecked services honestly',async()=>{
 request.mockResolvedValue({...sample,reservedCalls:25,readiness:{budget:{limit:25,remaining:0,exhausted:true,consistent:true,configuredWorkers:1},
  oldestPendingAt:null,oldestWaitingUploadAt:null,services:[{service:'storage',status:'unknown',checkedAt:null,code:null,successes:0,failures:0}]}});
 render(<SystemStatus/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('AI allowance exhausted');
 expect(screen.getByText(/25 of 25 shared calls/)).toBeVisible();
 expect(screen.getByText('unknown')).toBeVisible();
 expect(screen.getByText(/No request observed/)).toBeVisible();
});
