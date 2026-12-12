// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,render,screen,within} from '@testing-library/react';
import {TrustPage} from './trust-page';
const workspace = vi.hoisted(()=>({demo:true,profile:{role:'operator'}}));
vi.mock('./workspace-provider',()=>({useWorkspace:()=>workspace}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();workspace.profile.role='operator';});

it('shows a recorded benchmark in the demo with its provenance, cohort and elapsed time',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({status:'evaluated',metrics:{priorityAgreement:.75,processingP95Ms:810},denominators:{priorityAgreement:4,processingP95Ms:5},
    dataset:{name:'Development set',version:'test',samples:5,provenance:'Synthetic labels'},note:'Recorded benchmark'})));
  render(<TrustPage/>);
  expect(await screen.findByText('75.0%')).toBeVisible();
  expect(screen.getByText('810 ms')).toBeVisible();
  expect(screen.getByText('Denominator · 4')).toBeVisible();
  expect(screen.getByText('Synthetic labels')).toBeVisible();
  expect(screen.getByRole('heading',{name:'Extraction field agreement'})).toBeVisible();
  expect(screen.getByText(/including matches where both are Unknown/)).toBeVisible();
  expect(screen.getByRole('link',{name:'System status'})).toHaveAttribute('href','/demo?view=system');
});
it('keeps metrics unmeasured without a run and limits system status navigation to reviewers',async()=>{
  workspace.profile.role='field_viewer';
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({status:'not_evaluated',metrics:{},dataset:null,note:'No recorded run'})));
  render(<TrustPage/>);
  expect(await screen.findByText('No recorded run')).toBeVisible();
  expect(screen.getAllByText('Not measured')).toHaveLength(14);
  expect(screen.queryByRole('link',{name:'System status'})).toBeNull();
});

it('shows measured recall and immediate misses with their own cohorts and method version',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({status:'evaluated',measurementVersion:'2.0.0',
    metrics:{nonNullFactRecall:.5,immediateDangerMissRate:1},denominators:{nonNullFactRecall:6,immediateDangerMissRate:2},
    dataset:{name:'Development set',version:'test',samples:4,provenance:'Synthetic labels'},note:'Recorded benchmark'})));
  render(<TrustPage/>);
  expect(await screen.findByText('Measurement method · 2.0.0')).toBeVisible();
  const recall=screen.getByRole('heading',{name:'Reported-fact recall'}).parentElement!;
  const immediate=screen.getByRole('heading',{name:'Immediate-priority miss rate'}).parentElement!;
  expect(within(recall).getByText('50.0%')).toBeVisible();expect(within(recall).getByText('Denominator · 6')).toBeVisible();
  expect(within(immediate).getByText('100.0%')).toBeVisible();expect(within(immediate).getByText('Denominator · 2')).toBeVisible();
  expect(within(immediate).getByText(/An S0 to S1 downgrade counts as a miss/)).toBeVisible();
});
