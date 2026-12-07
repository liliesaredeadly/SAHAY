// @vitest-environment jsdom
import {act, cleanup, renderHook, waitFor} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import type {ReactNode} from 'react';
import {demoIncidents, demoProfile} from '../lib/demo';
import {useWorkspace, WorkspaceProvider} from './workspace-provider';

afterEach(() => {cleanup(); vi.unstubAllGlobals();});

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
