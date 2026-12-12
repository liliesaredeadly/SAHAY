// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import type {Incident, Profile, Role} from '../types/domain';
import {DetailPage} from './detail-page';
import {WorkspaceProvider} from './workspace-provider';

vi.mock('next/navigation', () => ({useRouter: () => ({replace: vi.fn()})}));

const source: Incident = {
  id: '11111111-1111-4111-8111-111111111111', title: 'School flood source', disasterDomain: 'flood',
  severity: 'S2', verificationStatus: 'needs_verification', status: 'active',
  reportedLocation: 'School gate 3', locationVerified: false, latitude: null, longitude: null,
  affectedPeople: null, injuries: null, confidence: .8, explanation: 'School flood reported.',
  flags: [], needs: [], suggestions: [], evidence: [],
  duplicateCandidateIds: ['22222222-2222-4222-8222-222222222222'],
  reports: [{id: 'report-one', incidentId: '11111111-1111-4111-8111-111111111111',
    originalText: 'Water rising at School gate 3; people need help.', reportedLocation: 'School gate 3',
    createdAt: '2026-12-11T10:00:00Z', channel: 'simulation', processingStatus: 'ready',
    language: ['en'], normalizedText: null, media: [], error: null}],
  createdAt: '2026-12-11T10:00:00Z', updatedAt: '2026-12-11T10:00:00Z', version: 1,
};
const candidate: Incident = {
  ...source, id: '22222222-2222-4222-8222-222222222222', title: 'Candidate school flood',
  duplicateCandidateIds: [], reports: [{...source.reports[0], id: 'report-two',
    incidentId: '22222222-2222-4222-8222-222222222222',
    originalText: 'Flood water blocking School gate 3. Rescue requested.'}],
};

beforeEach(() => {
  // jsdom does not implement native modal dialog methods.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {configurable: true, value: function(this: HTMLDialogElement) {this.open = true;}},
    close: {configurable: true, value: function(this: HTMLDialogElement) {this.open = false;}},
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

function openPage(role: Role, incidents = [source, candidate]) {
  const profile: Profile = {id: 'staff-one', displayName: 'Review tester', role};
  render(<WorkspaceProvider profile={profile} demo initialIncidents={incidents}>
    <DetailPage id={source.id}/>
  </WorkspaceProvider>);
}

it('lets an operator compare original sources and record a duplicate link from the full incident page', async () => {
  openPage('operator');
  const compare = await screen.findByRole('button', {name: 'Compare INC-22222222'});
  expect(compare).toBeEnabled();
  fireEvent.click(compare);
  const dialog = await screen.findByRole('dialog', {name: 'Compare possible duplicate'});
  expect(within(dialog).getByText(source.reports[0].originalText)).toBeVisible();
  expect(within(dialog).getByText(candidate.reports[0].originalText)).toBeVisible();
  const confirm = within(dialog).getByRole('button', {name: 'Confirm duplicate link'});
  expect(confirm).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('checkbox'));
  fireEvent.change(within(dialog).getByLabelText('Evidence for linking'), {
    target: {value: 'Both original sources describe the same school flood and timing.'},
  });
  fireEvent.click(confirm);
  expect(await screen.findByRole('link', {name: 'Open canonical incident ↗'}))
    .toHaveAttribute('href', '/incidents/22222222-2222-4222-8222-222222222222');
  expect(screen.queryByRole('dialog', {name: 'Compare possible duplicate'})).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Edit assessment'})).toBeDisabled();
});

it('closes hosted comparison and makes the acknowledged linked source read-only', async () => {
  let linked = false;
  let sourceRead = false;
  const profile: Profile = {id: 'staff-one', displayName: 'Review tester', role: 'operator'};
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/config') return Response.json({configured: true, aiConfigured: false});
    if (path === '/api/incidents') return Response.json({incidents: linked ? [candidate] : [source, candidate],
      profile, stats: null, nextCursor: null});
    if (path === '/api/incidents/' + source.id + '/duplicate') {
      linked = true;
      return Response.json({id: source.id, canonical_incident_id: candidate.id, status: 'active',
        verification_status: 'needs_verification', version: 2, updated_at: '2026-12-11T10:01:00Z'});
    }
    if (path === '/api/incidents/' + source.id) {
      sourceRead = true;
      return Response.json({incident: linked ? candidate : source});
    }
    if (path === '/api/incidents/' + candidate.id) return Response.json({incident: candidate});
    throw new Error('Unexpected test request: ' + path);
  });
  render(<WorkspaceProvider profile={profile}><DetailPage id={source.id}/></WorkspaceProvider>);
  await waitFor(() => {
    expect(sourceRead).toBe(true);
    expect(screen.getByRole('button', {name: 'Compare INC-22222222'})).toBeEnabled();
  });
  fireEvent.click(screen.getByRole('button', {name: 'Compare INC-22222222'}));
  const dialog = await screen.findByRole('dialog', {name: 'Compare possible duplicate'});
  fireEvent.click(within(dialog).getByRole('checkbox'));
  fireEvent.change(within(dialog).getByLabelText('Evidence for linking'), {target: {value: 'Same place and event confirmed'}});
  fireEvent.click(within(dialog).getByRole('button', {name: 'Confirm duplicate link'}));
  expect(await screen.findByRole('link', {name: 'Open canonical incident ↗'}))
    .toHaveAttribute('href', '/incidents/22222222-2222-4222-8222-222222222222');
  expect(screen.queryByRole('dialog', {name: 'Compare possible duplicate'})).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Edit assessment'})).toBeDisabled();
});

it('keeps the incidents separate when the operator dismisses the comparison', async () => {
  openPage('operator');
  fireEvent.click(await screen.findByRole('button', {name: 'Compare INC-22222222'}));
  const dialog = await screen.findByRole('dialog', {name: 'Compare possible duplicate'});
  fireEvent.click(within(dialog).getByRole('button', {name: 'Keep separate'}));
  expect(screen.queryByRole('dialog', {name: 'Compare possible duplicate'})).not.toBeInTheDocument();
  expect(screen.queryByRole('link', {name: 'Open canonical incident ↗'})).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Edit assessment'})).toBeEnabled();
});

it('reports an unavailable candidate without opening an empty comparison', async () => {
  openPage('operator', [source]);
  fireEvent.click(await screen.findByRole('button', {name: 'Compare INC-22222222'}));
  expect(await screen.findByText('Synthetic incident not found.')).toBeVisible();
  expect(screen.queryByRole('dialog', {name: 'Compare possible duplicate'})).not.toBeInTheDocument();
});

it.each(['citizen', 'field_viewer'] as const)('keeps duplicate comparison unavailable for %s access', async role => {
  openPage(role);
  const compare = await screen.findByRole('button', {name: 'Compare INC-22222222'});
  expect(compare).toBeDisabled();
  fireEvent.click(compare);
  expect(screen.queryByRole('dialog', {name: 'Compare possible duplicate'})).not.toBeInTheDocument();
});
