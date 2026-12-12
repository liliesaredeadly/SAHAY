// @vitest-environment jsdom
import {act, cleanup, renderHook, waitFor} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import type {ReactNode} from 'react';
import {demoIncidents, demoProfile} from '../lib/demo';
import {useWorkspace, WorkspaceProvider} from './workspace-provider';
import {readResponderLocation,shareResponderLocation} from './responder-location-data';

afterEach(() => {cleanup(); vi.unstubAllGlobals();});

it('retains the acknowledged hosted duplicate relationship when a pre-link reload arrives late', async () => {
  const source = {...demoIncidents[0], id: 'source-one', version: 7};
  const target = {...demoIncidents[1], id: 'target-one', version: 4};
  let releaseStale!: (response: Response) => void;
  const stale = new Promise<Response>(resolve => {releaseStale = resolve;});
  let reads = 0;
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/config') return Response.json({configured: true, aiConfigured: false});
    if (path === '/api/incidents/source-one/duplicate') return Response.json({
      id: 'source-one', canonical_incident_id: 'target-one', status: 'active',
      verification_status: 'confirmed', version: 8, updated_at: '2026-12-11T10:00:00Z',
    });
    if (path === '/api/incidents/source-one') return Response.json({incident: {...target, version: 5}});
    if (path === '/api/incidents') {
      reads++;
      if (reads === 2) return stale;
      return Response.json({incidents: reads === 1 ? [source, target] : [{...target, version: 5}],
        profile: demoProfile, stats: null, nextCursor: null});
    }
    throw new Error('Unexpected test request: ' + path);
  });
  const {result} = renderHook(useWorkspace, {wrapper: ({children}: {children: ReactNode}) =>
    <WorkspaceProvider profile={demoProfile}>{children}</WorkspaceProvider>});
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.watchIncident('source-one'));
  let refreshing!: Promise<void>;
  act(() => {refreshing = result.current.reload();});
  await act(() => result.current.linkDuplicate('source-one', 'target-one', 'Original reports checked'));
  expect(result.current.incidents.find(item => item.id === 'source-one')).toMatchObject({
    canonicalIncidentId: 'target-one', verificationStatus: 'confirmed', version: 8,
  });
  await act(async () => {
    releaseStale(Response.json({incidents: [source, target], profile: demoProfile, stats: null, nextCursor: null}));
    await refreshing;
  });
  expect(result.current.incidents.find(item => item.id === 'source-one')).toMatchObject({
    canonicalIncidentId: 'target-one', version: 8,
  });
  await act(() => result.current.reload());
  expect(result.current.incidents.find(item => item.id === 'source-one')).toMatchObject({
    canonicalIncidentId: 'target-one', version: 8,
  });
});

it('ends a responder share when a demo incident closes without any location panels mounted', async () => {
  const source={...demoIncidents[0],id:crypto.randomUUID(),reports:[{...demoIncidents[0].reports[0],id:crypto.randomUUID()}]};
  const reportId=source.reports[0].id;
  const {result}=renderHook(useWorkspace,{wrapper:({children}:{children:ReactNode})=>
    <WorkspaceProvider profile={demoProfile} demo initialIncidents={[source]}>{children}</WorkspaceProvider>});
  await shareResponderLocation(reportId,true,0,{teamName:'Synthetic team',status:'on_the_way',latitude:22.5,longitude:88.3,confirmed:true});
  await act(()=>result.current.act(source.id,'reject',undefined,'Exercise closed'));
  expect((await readResponderLocation(reportId,true)).marker).toBeNull();
  await act(()=>result.current.act(source.id,'reopen',undefined,'Exercise reopened'));
  expect((await readResponderLocation(reportId,true)).marker).toBeNull();
});

it('invalidates a responder share when a demo source is linked to another incident', async () => {
  const source={...demoIncidents[0],id:crypto.randomUUID(),reports:[{...demoIncidents[0].reports[0],id:crypto.randomUUID()}]};
  const target={...demoIncidents[1],id:crypto.randomUUID()};
  const reportId=source.reports[0].id;
  const {result}=renderHook(useWorkspace,{wrapper:({children}:{children:ReactNode})=>
    <WorkspaceProvider profile={demoProfile} demo initialIncidents={[source,target]}>{children}</WorkspaceProvider>});
  await shareResponderLocation(reportId,true,0,{teamName:'Synthetic team',status:'on_the_way',latitude:22.5,longitude:88.3,confirmed:true});
  await act(()=>result.current.linkDuplicate(source.id,target.id,'Linked synthetic sources'));
  expect((await readResponderLocation(reportId,true)).marker).toBeNull();
  await expect(shareResponderLocation(reportId,true,1,{teamName:'Synthetic team',status:'on_the_way',latitude:22.5,longitude:88.3,confirmed:true}))
    .rejects.toMatchObject({code:'VERSION_CONFLICT'});
});

it('ends a new duplicate-source share when the canonical demo incident closes', async () => {
  const source = {...demoIncidents[0], id: crypto.randomUUID(), reports: [{...demoIncidents[0].reports[0], id: crypto.randomUUID()}]};
  const target = {...demoIncidents[0], id: crypto.randomUUID(), reports: [{...demoIncidents[0].reports[0], id: crypto.randomUUID()}]};
  const reportId = source.reports[0].id;
  const input = {teamName: 'Synthetic team', status: 'on_the_way' as const, latitude: 22.5, longitude: 88.3, confirmed: true};
  const {result} = renderHook(useWorkspace, {wrapper: ({children}: {children: ReactNode}) =>
    <WorkspaceProvider profile={demoProfile} demo initialIncidents={[source, target]}>{children}</WorkspaceProvider>});
  await shareResponderLocation(reportId, true, 0, input);
  await act(() => result.current.linkDuplicate(source.id, target.id, 'Linked synthetic sources'));
  const afterLink = await readResponderLocation(reportId, true);
  expect(afterLink.marker).toBeNull();
  expect((await shareResponderLocation(reportId, true, afterLink.version, input)).marker).not.toBeNull();
  await act(() => result.current.act(target.id, 'reject', undefined, 'Exercise closed'));
  const closed = await readResponderLocation(reportId, true);
  expect(closed.marker).toBeNull();
  expect(result.current.incidents.find(incident => incident.id === source.id)).toMatchObject({canonicalIncidentId: target.id, status: 'rejected'});
  await expect(shareResponderLocation(reportId, true, closed.version, input)).rejects.toMatchObject({code: 'INACTIVE_REPORT'});
  await act(() => result.current.act(target.id, 'reopen', undefined, 'Exercise reopened'));
  expect(await readResponderLocation(reportId, true)).toEqual(closed);
  expect(result.current.incidents.find(incident => incident.id === source.id)).toMatchObject({status: 'active'});
  expect((await shareResponderLocation(reportId, true, closed.version, input)).marker).not.toBeNull();
});

it('keeps the active lane cursor when an older page from a previous lane arrives late', async () => {
  let sendOldPage!: (response: Response) => void;
  const oldPage = new Promise<Response>(resolve => {sendOldPage = resolve;});
  const fetchPage = vi.fn(async (path: string) => {
    if (path === '/api/config') return Response.json({configured: true, aiConfigured: false});
    if (path.includes('cursor=initial')) return oldPage;
    if (path.includes('filter=critical')) return Response.json({incidents: [], stats: null, nextCursor: 'critical-next'});
    return Response.json({incidents: [], profile: demoProfile, stats: null, nextCursor: 'initial'});
  });
  vi.stubGlobal('fetch', fetchPage);
  const {result} = renderHook(useWorkspace, {wrapper: ({children}: {children: ReactNode}) =>
    <WorkspaceProvider profile={demoProfile}>{children}</WorkspaceProvider>});
  await waitFor(() => expect(result.current.nextCursor).toBe('initial'));
  let paging!: Promise<void>;
  act(() => {paging = result.current.loadOlder();});
  await act(() => result.current.loadFilter('critical'));
  await act(async () => {sendOldPage(Response.json({incidents: demoIncidents, nextCursor: 'old-next'})); await paging;});
  expect(result.current.nextCursor).toBe('critical-next');
  expect(result.current.incidents).toHaveLength(0);
});

it('masks synthetic intake and keeps an immediate need ahead of an unassessed arrival', () => {
  const {result} = renderHook(useWorkspace, {wrapper: ({children}: {children: ReactNode}) =>
    <WorkspaceProvider profile={demoProfile} demo initialIncidents={demoIncidents}>{children}</WorkspaceProvider>});
  act(() => {result.current.addDemoReports(['Supplies needed. Contact person@example.test'], 'School, call 9876543210');});
  expect(result.current.incidents[0].title).toBe('Water rising near school');
  const added = result.current.incidents.find(item => item.reports[0].originalText.includes('Supplies needed'));
  expect(added?.reports[0].originalText).toContain('[EMAIL]');
  expect(added?.reports[0].reportedLocation).toContain('[PHONE]');
  expect(added?.severity).toBeNull();
});

it('clears a verified map pin after a place edit and preserves need evidence and the original source', async () => {
  const original = demoIncidents.find(item => item.locationVerified)!;
  const {result} = renderHook(useWorkspace, {wrapper: ({children}: {children: ReactNode}) =>
    <WorkspaceProvider profile={demoProfile} demo initialIncidents={[original]}>{children}</WorkspaceProvider>});
  const {id, domain, urgency, title, explanation} = original.needs[0];
  await act(() => result.current.act(original.id, 'edit', {
    reportedLocation: 'Another synthetic school', needs: [{id, domain, urgency, title, explanation}],
  }, 'Updated after reviewing the source'));
  const changed = result.current.incidents[0];
  expect(changed).toMatchObject({locationVerified: false, latitude: null, longitude: null});
  expect(changed.needs[0].evidence).toEqual(original.needs[0].evidence);
  expect(changed.reports).toEqual(original.reports);
});
