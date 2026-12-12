// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ReportLocationReview} from './report-location-review';
import {readLocation,type ShareState} from './report-location-data';
import {AccountAccessContext} from './account-access';
vi.mock('./report-location-data',async original=>({...await original<typeof import('./report-location-data')>(),readLocation:vi.fn()}));
function visibility(value:'visible'|'hidden'){Object.defineProperty(document,'visibilityState',{configurable:true,value});document.dispatchEvent(new Event('visibilitychange'));}
function connected(value:boolean){Object.defineProperty(navigator,'onLine',{configurable:true,value});window.dispatchEvent(new Event(value?'online':'offline'));}
const point=(latitude=21):ShareState=>({version:1,marker:{sessionId:null,mode:'once',latitude,longitude:88,accuracy:10,startedAt:new Date().toISOString(),capturedAt:new Date().toISOString(),receivedAt:new Date().toISOString(),expiresAt:null}});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-12T00:00:00Z'));visibility('visible');connected(true);vi.mocked(readLocation).mockReset().mockResolvedValue(point());});
afterEach(()=>{cleanup();vi.useRealTimers();});
it('does not poll while hidden or offline and reads fresh state on foreground/reconnect',async()=>{
 render(<ReportLocationReview reportId="one" demo={false}/>);await act(async()=>vi.advanceTimersByTimeAsync(15000));expect(readLocation).not.toHaveBeenCalled();
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Private reporter location'})));expect(readLocation).toHaveBeenCalledTimes(1);
 act(()=>visibility('hidden'));await act(async()=>vi.advanceTimersByTimeAsync(15000));expect(readLocation).toHaveBeenCalledTimes(1);
 await act(async()=>visibility('visible'));expect(readLocation).toHaveBeenCalledTimes(2);
 act(()=>connected(false));await act(async()=>vi.advanceTimersByTimeAsync(15000));expect(readLocation).toHaveBeenCalledTimes(2);
 await act(async()=>connected(true));expect(readLocation).toHaveBeenCalledTimes(3);
});
it('aborts stale reads on hide, account cancellation and unmount and ignores late packets',async()=>{
 const pending:Array<{signal?:AbortSignal;resolve:(value:ShareState)=>void}>=[];
 vi.mocked(readLocation).mockImplementation((_id,_demo,signal)=>new Promise(resolve=>pending.push({signal,resolve})));
 const account=new AbortController();const view=render(<AccountAccessContext.Provider value={{signal:account.signal,reject:()=>{}}}><ReportLocationReview reportId="one" demo={false}/></AccountAccessContext.Provider>);
 fireEvent.click(screen.getByRole('button',{name:'Private reporter location'}));expect(pending).toHaveLength(1);
 act(()=>visibility('hidden'));expect(pending[0].signal?.aborted).toBe(true);await act(async()=>pending[0].resolve(point()));expect(screen.queryByRole('link')).toBeNull();
 act(()=>visibility('visible'));expect(pending).toHaveLength(2);act(()=>account.abort());expect(pending[1].signal?.aborted).toBe(true);expect(screen.getByRole('status').textContent).toContain('Location paused');await act(async()=>pending[1].resolve(point()));expect(screen.queryByRole('link')).toBeNull();view.unmount();
});
it('never renders a previous report point after the report changes before a new read completes',async()=>{
 const view=render(<ReportLocationReview reportId="one" demo={false}/>);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Private reporter location'})));expect(screen.getByRole('link')).toBeTruthy();
 vi.mocked(readLocation).mockImplementation(()=>new Promise(()=>{}));view.rerender(<ReportLocationReview reportId="two" demo={false}/>);expect(screen.queryByRole('link')).toBeNull();
});
it('clears an old owner point immediately and aborts reads on owner changes and unmount',async()=>{
 const view=render(<ReportLocationReview reportId="one" ownerId="owner-a" demo={false}/>);await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Private reporter location'})));expect(screen.getByRole('link')).toBeTruthy();
 const reads:Array<{signal?:AbortSignal;resolve:(value:ShareState)=>void}>=[];vi.mocked(readLocation).mockImplementation((_id,_demo,signal)=>new Promise(resolve=>reads.push({signal,resolve})));
 view.rerender(<ReportLocationReview reportId="one" ownerId="owner-b" demo={false}/>);expect(screen.queryByRole('link')).toBeNull();expect(reads).toHaveLength(1);
 view.rerender(<ReportLocationReview reportId="one" ownerId="owner-c" demo={false}/>);expect(reads[0].signal?.aborted).toBe(true);expect(reads).toHaveLength(2);await act(async()=>reads[0].resolve(point()));expect(screen.queryByRole('link')).toBeNull();view.unmount();expect(reads[1].signal?.aborted).toBe(true);
});
