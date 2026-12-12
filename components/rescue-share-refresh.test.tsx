// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ReportLocationSharing} from './report-location-sharing';
import {RescueTrackingPanel} from './rescue-tracking';
import {readRescueTracking,seedDemoRescueTracking} from './rescue-tracking-data';
import {writeFix} from './report-location-data';
const acknowledged='sahay-report-location-acknowledged';
let payloads:unknown[]=[];
const observe=(event:Event)=>payloads.push((event as CustomEvent).detail);
beforeEach(()=>{payloads=[];window.addEventListener(acknowledged,observe);vi.useFakeTimers();Object.defineProperty(navigator,'onLine',{configurable:true,value:true});Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});});
afterEach(()=>{window.removeEventListener(acknowledged,observe);cleanup();vi.useRealTimers();});
it('refreshes owner grant controls after a share/stop acknowledgement without waiting for the independent poll or granting team access',async()=>{
 const reportId=crypto.randomUUID(),ownerId=crypto.randomUUID();seedDemoRescueTracking(reportId,{responderId:crypto.randomUUID(),teamName:'Training River Team'});
 render(<><ReportLocationSharing reportId={reportId} ownerId={ownerId} demo/><RescueTrackingPanel reportId={reportId} ownerId={ownerId} mode="owner" demo/></>);await act(async()=>{});
 fireEvent.click(screen.getByRole('button',{name:'Private reporter location'}));await act(async()=>{});await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Share live for 15 minutes'})));
 expect(screen.getByText('Live location shared')).toBeTruthy();expect(screen.getByRole('button',{name:'Allow Training River Team to see my location'})).toBeTruthy();expect((await readRescueTracking(reportId,true)).victimAccess.allowed).toBe(false);
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:/^Stop sharing$/})));expect(screen.queryByRole('button',{name:'Allow Training River Team to see my location'})).toBeNull();expect((await readRescueTracking(reportId,true)).victimAccess.allowed).toBe(false);
 expect(payloads).toEqual([{reportId},{reportId}]);
});
it('does not publish a local acknowledgement when a share is rejected',async()=>{
 const reportId=crypto.randomUUID();await expect(writeFix(reportId,true,{id:crypto.randomUUID(),base:1,mode:'once',start:Date.now()},{latitude:21,longitude:88,accuracy:10,timestamp:Date.now()},false,new AbortController().signal)).rejects.toThrow('SHARE_CHANGED');expect(payloads).toEqual([]);
});
