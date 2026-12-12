// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach, beforeEach, expect, it} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {demoIncidents, demoProfile} from '../lib/demo';
import type {Incident} from '../types/domain';
import {Dashboard} from './dashboard';
import {WorkspaceProvider} from './workspace-provider';

const sourceId = '11111111-1111-4111-8111-111111111111';
const candidateId = '22222222-2222-4222-8222-222222222222';
const source: Incident = {
  ...demoIncidents[0], id: sourceId, title: 'School flood source',
  duplicateCandidateIds: [candidateId], needs: [],
  reports: [{...demoIncidents[0].reports[0], id: 'source-report', incidentId: sourceId}],
};
const candidate: Incident = {
  ...source, id: candidateId, title: 'Candidate school flood', duplicateCandidateIds: [],
  reports: [{...source.reports[0], id: 'candidate-report', incidentId: candidateId,
    originalText: 'Flood water blocking the school. Rescue requested.'}],
};

beforeEach(() => {
  // jsdom has no native modal dialog implementation.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {configurable: true, value: function(this: HTMLDialogElement) {this.open = true;}},
    close: {configurable: true, value: function(this: HTMLDialogElement) {this.open = false;}},
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

it('closes duplicate comparison after linking and keeps the linked source read-only', async () => {
  render(<WorkspaceProvider profile={demoProfile} demo initialIncidents={[source, candidate]}>
    <Dashboard/>
  </WorkspaceProvider>);
  fireEvent.click(within(screen.getByRole('article', {name: 'School flood source'}))
    .getByRole('button', {name: 'Review report'}));
  fireEvent.click(screen.getByRole('button', {name: 'Compare INC-22222222'}));
  const comparison = await screen.findByRole('dialog', {name: 'Compare possible duplicate'});
  fireEvent.click(within(comparison).getByRole('checkbox'));
  fireEvent.change(within(comparison).getByLabelText('Evidence for linking'), {
    target: {value: 'Both original sources describe the same school flood and timing.'},
  });
  fireEvent.click(within(comparison).getByRole('button', {name: 'Confirm duplicate link'}));

  await waitFor(() => expect(screen.queryByRole('dialog', {name: 'Compare possible duplicate'}))
    .not.toBeInTheDocument());
  expect(screen.queryByRole('article', {name: 'School flood source'})).not.toBeInTheDocument();
  const review = screen.getByRole('dialog', {name: 'Review incident'});
  expect(within(review).getByRole('link', {name: 'Open canonical incident ↗'}))
    .toHaveAttribute('href', '/incidents/22222222-2222-4222-8222-222222222222');
  expect(within(review).getByRole('button', {name: 'Edit assessment'})).toBeDisabled();
});
