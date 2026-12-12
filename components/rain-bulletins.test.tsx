// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {RainBulletins} from './rain-bulletins';
import type {SavedArea} from './citizen-area';

const {request}=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../hooks/api',()=>({request}));

const originalArea:SavedArea={state:'West Bengal',district:'Kolkata',language:'en',latitude:null,longitude:null};
const nextArea:SavedArea={...originalArea,district:'Howrah'};
const owner='synthetic-citizen-one';
function bulletins(headline:string) {
  return {checkedAt:new Date().toISOString(),warnings:[{id:headline,headline,description:'Synthetic exercise only',instruction:'Review the exercise',
    issuer:'Synthetic issuer',severity:'Severe',effectiveAt:new Date().toISOString(),expiresAt:new Date(Date.now()+3_600_000).toISOString(),
    sourceUrl:'https://sachet.ndma.gov.in/',language:'en'}]};
}
function deferred<T>() {
  let resolve!:(value:T)=>void,reject!:(reason:Error)=>void;
  const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
function cacheKey(area:SavedArea,actor=owner) {
  return 'sahay-rain:'+actor+':'+new URLSearchParams({state:area.state,district:area.district,language:area.language});
}
beforeEach(()=>{
  vi.clearAllMocks();localStorage.clear();
  vi.spyOn(navigator,'onLine','get').mockReturnValue(true);
});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

it.each([
  {dimension:'district',area:nextArea,actor:owner},
  {dimension:'state',area:{...originalArea,state:'Assam'},actor:owner},
  {dimension:'language',area:{...originalArea,language:'bn'},actor:owner},
  {dimension:'owner',area:originalArea,actor:'synthetic-citizen-two'},
])('hides previous warnings immediately after a $dimension change and keeps them hidden if fetching fails',async({area,actor})=>{
  const pending=deferred<ReturnType<typeof bulletins>>();
  request.mockResolvedValueOnce(bulletins('Previous scope warning')).mockImplementationOnce(()=>pending.promise);
  const view=render(<RainBulletins area={originalArea} owner={owner} demo={false}/>);
  await screen.findByText('Previous scope warning');
  view.rerender(<RainBulletins area={area} owner={actor} demo={false}/>);
  expect(screen.queryByText('Previous scope warning')).toBeNull();
  expect(screen.queryByText(/Last checked/)).toBeNull();
  await act(async()=>pending.reject(new Error('Synthetic weather outage')));
  expect(screen.getByRole('status')).toHaveTextContent('Current warnings are unavailable');
  expect(screen.queryByText('Previous scope warning')).toBeNull();
  expect(screen.queryByText(/No active heavy-rain bulletin/)).toBeNull();
});

it.each(['invalid JSON',JSON.stringify({checkedAt:new Date().toISOString(),warnings:null})])('does not reuse a previous scope when the replacement cache is invalid: %s',async invalid=>{
  request.mockResolvedValueOnce(bulletins('Previous scope warning')).mockRejectedValueOnce(new Error('Synthetic weather outage'));
  const view=render(<RainBulletins area={originalArea} owner={owner} demo={false}/>);
  await screen.findByText('Previous scope warning');
  localStorage.setItem(cacheKey(nextArea),invalid);
  view.rerender(<RainBulletins area={nextArea} owner={owner} demo={false}/>);
  await screen.findByText(/Current warnings are unavailable/);
  expect(screen.queryByText('Previous scope warning')).toBeNull();
});

it('uses only the replacement scope cache and preserves it during an outage and same-scope refresh',async()=>{
  request.mockResolvedValueOnce(bulletins('Previous scope warning')).mockRejectedValue(new Error('Synthetic weather outage'));
  const view=render(<RainBulletins area={originalArea} owner={owner} demo={false}/>);
  await screen.findByText('Previous scope warning');
  localStorage.setItem(cacheKey(nextArea),JSON.stringify(bulletins('Matching scope warning')));
  view.rerender(<RainBulletins area={nextArea} owner={owner} demo={false}/>);
  await screen.findByText(/Current warnings are unavailable/);
  expect(screen.queryByText('Previous scope warning')).toBeNull();
  expect(screen.getByText('Matching scope warning')).toBeVisible();
  expect(screen.getByText(/Last checked/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Refresh warnings'}));
  await screen.findByText(/Current warnings are unavailable/);
  expect(screen.getByText('Matching scope warning')).toBeVisible();
});

it('ignores a late response from an aborted previous scope',async()=>{
  const obsolete=deferred<ReturnType<typeof bulletins>>(),replacement=deferred<ReturnType<typeof bulletins>>();
  request.mockImplementationOnce(()=>obsolete.promise).mockImplementationOnce(()=>replacement.promise);
  const view=render(<RainBulletins area={originalArea} owner={owner} demo={false}/>);
  const firstSignal=request.mock.calls[0][1].signal as AbortSignal;
  view.rerender(<RainBulletins area={nextArea} owner={owner} demo={false}/>);
  expect(firstSignal.aborted).toBe(true);
  await act(async()=>replacement.resolve(bulletins('Current scope warning')));
  await act(async()=>obsolete.resolve(bulletins('Obsolete scope warning')));
  expect(screen.getByText('Current scope warning')).toBeVisible();
  expect(screen.queryByText('Obsolete scope warning')).toBeNull();
});
