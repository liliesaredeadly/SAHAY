// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach, expect, it, vi} from 'vitest';
import {act,cleanup, fireEvent, render, screen} from '@testing-library/react';
import {CitizenDashboard,CitizenShell} from './citizen-workspace';

const {signOut,getUser,router,listeners,bindOwner}=vi.hoisted(()=>({signOut:vi.fn(),getUser:vi.fn(),bindOwner:vi.fn(async()=>{}),
 router:{replace:vi.fn(),refresh:vi.fn()},listeners:new Set<(event:string,next:{user:{id:string}}|null)=>void>()}));
vi.mock('../lib/supabase/browser',()=>({createClient:()=>({auth:{signOut,getUser,onAuthStateChange:(listener:(event:string,next:{user:{id:string}}|null)=>void)=>{
 listeners.add(listener);listener('INITIAL_SESSION',{user:{id:'citizen-one'}});
 return {data:{subscription:{unsubscribe:()=>listeners.delete(listener)}}};
}}})}));
vi.mock('../domains/notifications/device',()=>({bindNotificationOwner:bindOwner}));
vi.mock('./citizen-area',()=>({CitizenAreaProvider:({children}:{children:React.ReactNode})=>children,CitizenAreaTrigger:()=>null,CitizenWeather:()=>null,useSavedArea:()=>null}));
vi.mock('./citizen-outbox',()=>({CitizenDelivery:()=>null,useCitizenOutbox:()=>null}));
vi.mock('../hooks/use-rescue-gps',()=>({RescueLocationRevocations:()=>null}));
vi.mock('./nearby-reports',()=>({NearbyReports:()=>null}));

vi.mock('next/navigation', () => ({useRouter: () => router}));
vi.mock('./workspace-provider', () => ({useWorkspace: () => ({
  demo: false, profile: {id: 'citizen-one'}, incidents: [],
})}));
// Location widgets have separate polling/consent tests; this regression checks the receipt text.
vi.mock('./report-location-sharing', () => ({ReportLocationSharing: () => null,ReportLocationRevocations:()=>null}));
vi.mock('./responder-location', () => ({ResponderLocationView: () => null}));
vi.mock('./rescue-tracking', () => ({RescueTrackingPanel:({reportId}:{reportId:string}) => <div data-testid="tracking-panel">Tracking {reportId}</div>}));

afterEach(()=>{cleanup();listeners.clear();router.replace.mockClear();router.refresh.mockClear();bindOwner.mockClear();});

it('unmounts private actions and navigation before a pending signout can open another report',async()=>{
  signOut.mockImplementation(()=>new Promise(()=>{}));
  render(<CitizenShell><button>Open another private report</button></CitizenShell>);
  fireEvent.click(screen.getByRole('button',{name:'Sign out'}));
  expect(screen.queryByRole('button',{name:'Open another private report'})).toBeNull();
  expect(screen.queryByRole('link',{name:'Rescue tasks'})).toBeNull();
  expect(screen.queryByRole('link',{name:'SAHAY citizen dashboard'})).toBeNull();
});

it('does not offer another signout while the first failed attempt is still verifying the account',async()=>{
  signOut.mockResolvedValue({error:new Error('Temporary connection failure')});
  let verified!:(value:unknown)=>void;
  getUser.mockImplementation(()=>new Promise(resolve=>{verified=resolve;}));
  render(<CitizenShell><button>Private action</button></CitizenShell>);
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Sign out'})));
  expect(screen.queryByRole('button',{name:'Private action'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Retry sign out'})).toBeNull();
  await act(async()=>verified({data:{user:{id:'citizen-one'}},error:null}));
  expect(screen.getByRole('button',{name:'Private action'})).toBeVisible();
});

it('does not navigate a newer account after a delayed citizen signout completes',async()=>{
 let complete!:(value:unknown)=>void;
 signOut.mockImplementation(()=>new Promise(resolve=>{complete=resolve;}));
 render(<CitizenShell><button>Private action</button></CitizenShell>);
 fireEvent.click(screen.getByRole('button',{name:'Sign out'}));
 act(()=>{for(const listener of listeners)listener('SIGNED_IN',{user:{id:'citizen-two'}});});
 await act(async()=>complete({error:null}));
 expect(bindOwner).toHaveBeenCalledWith(null,'citizen-one');
 expect(router.replace).not.toHaveBeenCalled();
 expect(screen.queryByRole('button',{name:'Private action'})).toBeNull();
});

it('mounts only one private tracking panel across a page of receipts',()=>{
  render(<CitizenDashboard receipts={['receipt-one','receipt-two'].map(id=>({
    id,submitted_at:'2026-12-11T08:00:00Z',message:id,place:null,attachment_count:0,review_status:'received' as const,
  }))}/>);
  expect(screen.queryByTestId('tracking-panel')).toBeNull();
  const toggles=screen.getAllByRole('button',{name:'Private rescue tracking'});
  fireEvent.click(toggles[0]);
  expect(screen.getAllByTestId('tracking-panel')).toHaveLength(1);
  expect(screen.getByTestId('tracking-panel')).toHaveTextContent('receipt-one');
  fireEvent.click(toggles[1]);
  expect(screen.getAllByTestId('tracking-panel')).toHaveLength(1);
  expect(screen.getByTestId('tracking-panel')).toHaveTextContent('receipt-two');
  fireEvent.click(toggles[1]);
  expect(screen.queryByTestId('tracking-panel')).toBeNull();
});

it.each(['received', 'reviewed'] as const)(
  'does not claim an assessment exists when processing finished with a manual fallback (%s)', reviewStatus => {
    // A budget fallback and a successful assessment both use processing_status = ready.
    // The receipt has no assessment result and must not infer one from that status.
    render(<CitizenDashboard receipts={[{
      id: 'receipt-one', submitted_at: '2026-12-11T08:00:00Z', message: 'Water is rising.',
      place: null, attachment_count: 0, review_status: reviewStatus, assessment: 'ready',
    }]}/>);

    expect(screen.getByText('Processing complete')).toBeVisible();
    expect(screen.queryByText(/Assessment ready/i)).toBeNull();
    expect(screen.getByText(reviewStatus === 'reviewed' ? 'Reviewed' : 'Awaiting review')).toBeVisible();
    if (reviewStatus === 'reviewed') expect(screen.queryByText('Awaiting review')).toBeNull();
  },
);
