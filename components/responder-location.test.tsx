// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {demoIncidents, demoProfile} from '../lib/demo';
import {IncidentDetail} from './incident-detail';
import {ResponderLocationEditor, ResponderLocationView} from './responder-location';
import {readResponderLocation, setDemoResponderLocationActive, shareResponderLocation, type ResponderLocationState} from './responder-location-data';

const {rpc, onAuthStateChange} = vi.hoisted(() => ({rpc: vi.fn(), onAuthStateChange: vi.fn()}));
vi.mock('../lib/supabase/browser', () => ({createClient: () => ({rpc, auth: {onAuthStateChange}})}));

const expectedOwnerId = 'training-operator';
let authChanged: (event: string, session: {user: {id: string}} | null) => void;
let reportId: string;
let current: ResponderLocationState;

function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', {configurable: true, value: online});
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

function marker(expiresAfter = 30 * 60_000) {
  return {
    teamName: 'Training Rescue Team', status: 'on_the_way' as const,
    latitude: 22.57, longitude: 88.36,
    updatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + expiresAfter).toISOString(),
  };
}

beforeEach(() => {
  reportId = crypto.randomUUID();
  current = {version: 0, marker: null};
  setOnline(true);
  onAuthStateChange.mockReset().mockImplementation(callback => {
    authChanged = callback;
    callback('INITIAL_SESSION', {user: {id: expectedOwnerId}});
    return {data: {subscription: {unsubscribe() {}}}};
  });
  rpc.mockReset().mockImplementation(async (name, args) => {
    if (name === 'change_responder_location') {
      if (args.p_version !== current.version) return {data: null, error: {message: 'VERSION_CONFLICT'}};
      current = {
        version: current.version + 1,
        marker: args.p_action === 'stop' ? null : {
          ...marker(), teamName: args.p_team_name, status: args.p_status,
          latitude: args.p_latitude, longitude: args.p_longitude,
        },
      };
    }
    return {data: current, error: null};
  });
});

async function openStaffEditor() {
  render(<ResponderLocationEditor {...{reportId, expectedOwnerId}} active demo={false}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Share responding team location'}));
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('places rescue assignment and the unassigned manual editor beside an original source for reviewers only', async () => {
  const props = {incident: demoIncidents[0], profile: demoProfile, onAction: vi.fn(), onNeed: vi.fn(), demo: true};
  const {rerender} = render(<IncidentDetail {...props}/>);
  fireEvent.click(screen.getByRole('button',{name:'Manage rescue assignment'}));
  expect(await screen.findByRole('button', {name: 'Share responding team location'})).toBeVisible();
  rerender(<IncidentDetail {...props} profile={{...demoProfile, role: 'field_viewer'}}/>);
  expect(screen.queryByRole('button', {name: 'Share responding team location'})).toBeNull();
  expect(screen.queryByRole('button', {name: 'Manage rescue assignment'})).toBeNull();
});

it('requires confirmation to publish and uses the acknowledged version to stop', async () => {
  await openStaffEditor();
  const save = await screen.findByRole('button', {name: 'Share location'});
  fireEvent.change(screen.getByLabelText('Team name'), {target: {value: 'River Team'}});
  fireEvent.change(screen.getByLabelText('Latitude'), {target: {value: '0'}});
  fireEvent.change(screen.getByLabelText('Longitude'), {target: {value: '88.36'}});
  expect(save).toBeDisabled();
  expect(rpc.mock.calls.filter(([name]) => name === 'change_responder_location')).toHaveLength(0);
  fireEvent.click(screen.getByRole('checkbox', {name: 'I confirmed this team is responding'}));
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await screen.findByText('Team location shared.');
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(rpc).toHaveBeenCalledWith('change_responder_location', expect.objectContaining({
    p_report_id: reportId, p_version: 0, p_action: 'share', p_confirmed: true, p_latitude: 0, p_longitude: 88.36,
  }));
  cleanup();

  render(<ResponderLocationView {...{reportId}} active demo={false}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Private responding team location'}));
  expect(await screen.findByRole('link', {name: /Open team position in Google Maps/})).toHaveAttribute('href', expect.stringContaining('0%2C88.36'));
  expect(screen.getByText('River Team')).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('button', {name: 'Stop sharing'})).toBeNull();
  cleanup();

  await openStaffEditor();
  fireEvent.click(await screen.findByRole('button', {name: 'Stop sharing'}));
  await screen.findByText('Team location sharing stopped.');
  expect(rpc).toHaveBeenCalledWith('change_responder_location', expect.objectContaining({p_report_id: reportId, p_version: 1, p_action: 'stop'}));
});

it('reloads a conflicting share and requires the reviewer to confirm again', async () => {
  current = {version: 1, marker: marker()};
  await openStaffEditor();
  await screen.findByDisplayValue('Training Rescue Team');
  fireEvent.change(screen.getByLabelText('Longitude'), {target: {value: '88.37'}});
  fireEvent.click(screen.getByRole('checkbox'));
  current = {version: 2, marker: {...marker(), teamName: 'New Team', longitude: 88.38}};
  fireEvent.click(screen.getByRole('button', {name: 'Update location'}));
  await screen.findByDisplayValue('New Team');
  expect(screen.getByLabelText('Longitude')).toHaveValue(88.38);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByRole('button', {name: 'Update location'})).toBeDisabled();
  expect(rpc.mock.calls.filter(([name]) => name === 'change_responder_location')).toHaveLength(1);
});

it('loads the current share on reconnect while a previous recovery read is outstanding', async () => {
  current = {version: 1, marker: marker()};
  await openStaffEditor();
  await screen.findByDisplayValue('Training Rescue Team');
  fireEvent.click(screen.getByRole('checkbox'));
  current = {version: 2, marker: {...marker(), teamName: 'Reconnected Team'}};
  let finishOldRead: () => void = () => {};
  rpc.mockResolvedValueOnce({data: null, error: {message: 'VERSION_CONFLICT'}})
    .mockImplementationOnce(() => new Promise(resolve => {
      finishOldRead = () => resolve({data: {version: 1, marker: marker()}, error: null});
    }));
  fireEvent.click(screen.getByRole('button', {name: 'Update location'}));
  await screen.findByRole('alert');
  act(() => setOnline(false));
  act(() => setOnline(true));
  await screen.findByDisplayValue('Reconnected Team');
  await act(async () => finishOldRead());
  expect(screen.getByLabelText('Team name')).toHaveValue('Reconnected Team');
});

it.each([
  ['SIGNED_OUT', null],
  ['SIGNED_IN', {user: {id: 'another-operator'}}],
] as const)('clears the open staff editor on %s even with a read in flight', async (event, session) => {
  current = {version: 1, marker: marker()};
  await openStaffEditor();
  await screen.findByDisplayValue('Training Rescue Team');
  let finishRead: (value: {data: ResponderLocationState; error: null}) => void = () => {};
  rpc.mockImplementationOnce(() => new Promise(resolve => {finishRead = resolve;}));
  fireEvent(document, new Event('visibilitychange'));
  act(() => authChanged?.(event, session));
  expect(screen.queryByLabelText('Latitude')).toBeNull();
  expect(screen.queryByDisplayValue('Training Rescue Team')).toBeNull();
  expect(rpc.mock.calls.filter(([name]) => name === 'read_responder_location')).toHaveLength(2);
  await act(async () => finishRead({data: {...current, marker: {...marker(), teamName: 'Late private team'}}, error: null}));
  expect(screen.queryByDisplayValue('Late private team')).toBeNull();
});

it('preserves a draft on unchanged reads and discards it after a remote stop', async () => {
  current = {version: 1, marker: marker()};
  await openStaffEditor();
  await screen.findByDisplayValue('Training Rescue Team');
  fireEvent.change(screen.getByLabelText('Longitude'), {target: {value: '88.37'}});
  fireEvent.click(screen.getByRole('checkbox'));
  await act(async () => fireEvent(document, new Event('visibilitychange')));
  expect(rpc.mock.calls.filter(([name]) => name === 'read_responder_location')).toHaveLength(2);
  expect(screen.getByLabelText('Longitude')).toHaveValue(88.37);
  expect(screen.getByRole('checkbox')).toBeChecked();
  current = {version: 2, marker: null};
  fireEvent(document, new Event('visibilitychange'));
  await waitFor(() => expect(screen.queryByText(/Current share expires/)).toBeNull());
  expect(screen.getByLabelText('Longitude')).toHaveValue(null);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
});

it('polls the visible staff editor and clears a failed current share', async () => {
  vi.useFakeTimers();
  current = {version: 1, marker: marker()};
  await openStaffEditor();
  await act(async () => {});
  expect(screen.getByText(/Current share expires/)).toBeVisible();
  rpc.mockResolvedValueOnce({data: null, error: {message: 'Network unavailable'}});
  await act(async () => vi.advanceTimersByTimeAsync(5_000));
  expect(screen.queryByText(/Current share expires/)).toBeNull();
  expect(screen.queryByDisplayValue('Training Rescue Team')).toBeNull();
  expect(screen.getByRole('alert')).toBeVisible();
});

it('ignores a foreground read completed after a saved location update', async () => {
  current = {version: 1, marker: marker()};
  await openStaffEditor();
  await screen.findByDisplayValue('Training Rescue Team');
  let finishRead: (value: {data: ResponderLocationState; error: null}) => void = () => {};
  rpc.mockImplementationOnce(() => new Promise(resolve => {finishRead = resolve;}));
  fireEvent(document, new Event('visibilitychange'));
  expect(rpc.mock.calls.filter(([name]) => name === 'read_responder_location')).toHaveLength(2);
  fireEvent.change(screen.getByLabelText('Longitude'), {target: {value: '88.37'}});
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', {name: 'Update location'}));
  await screen.findByText('Team location updated.');
  await act(async () => finishRead({data: {version: 1, marker: marker()}, error: null}));
  expect(screen.getByLabelText('Longitude')).toHaveValue(88.37);
});

it('removes the point when a foreground read fails or the connection goes offline', async () => {
  current = {version: 1, marker: marker()};
  render(<ResponderLocationView {...{reportId}} active demo={false}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Private responding team location'}));
  await screen.findByRole('link', {name: /Google Maps/});
  rpc.mockResolvedValueOnce({data: null, error: {message: 'Network unavailable'}});
  fireEvent(document, new Event('visibilitychange'));
  await screen.findByText(/Team location unavailable/);
  expect(screen.queryByRole('link', {name: /Google Maps/})).toBeNull();
  fireEvent(document, new Event('visibilitychange'));
  await screen.findByRole('link', {name: /Google Maps/});
  act(() => setOnline(false));
  expect(screen.getByText(/Offline/)).toBeVisible();
  expect(screen.queryByRole('link', {name: /Google Maps/})).toBeNull();
  act(() => setOnline(true));
  await screen.findByRole('link', {name: /Google Maps/});
});

it('does not show a late read from a previous report', async () => {
  let finishOldRead: (value: {data: ResponderLocationState; error: null}) => void = () => {};
  rpc.mockImplementation(() => new Promise(resolve => {finishOldRead = resolve;}));
  const {rerender} = render(<ResponderLocationView {...{reportId}} active demo={false}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Private responding team location'}));
  rpc.mockResolvedValue({data: {version: 0, marker: null}, error: null});
  rerender(<ResponderLocationView reportId={crypto.randomUUID()} active demo={false}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Private responding team location'}));
  await screen.findByText(/No responding team location is currently shared/);
  await act(async () => finishOldRead({data: {version: 1, marker: marker()}, error: null}));
  expect(screen.queryByRole('link', {name: /Google Maps/})).toBeNull();
});

it('hides an expired marker between polls', async () => {
  vi.useFakeTimers();
  current = {version: 1, marker: marker(300)};
  render(<ResponderLocationView {...{reportId}} active demo={false}/>);
  await act(async () => fireEvent.click(screen.getByRole('button', {name: 'Private responding team location'})));
  expect(screen.getByRole('link', {name: /Google Maps/})).toBeVisible();
  await act(async () => vi.advanceTimersByTimeAsync(300));
  expect(screen.getByText(/No responding team location is currently shared/)).toBeVisible();
  expect(screen.queryByRole('link', {name: /Google Maps/})).toBeNull();
});

it('leaves a reopened demo receipt without the previous position', async () => {
  await shareResponderLocation(reportId, true, 0, {...marker(), confirmed: true});
  const props = {reportId, demo: true};
  const {rerender} = render(<ResponderLocationView {...props} active/>);
  fireEvent.click(screen.getByRole('button', {name: 'Private responding team location'}));
  await screen.findByText('Training Rescue Team');
  setDemoResponderLocationActive(reportId, false);
  rerender(<ResponderLocationView {...props} active={false}/>);
  expect(screen.queryByRole('link', {name: /Google Maps/})).toBeNull();
  setDemoResponderLocationActive(reportId, true);
  rerender(<ResponderLocationView {...props} active/>);
  fireEvent.click(screen.getByRole('button', {name: 'Private responding team location'}));
  await screen.findByText(/No responding team location is currently shared/);
  expect(rpc).not.toHaveBeenCalled();
});

it('does not let a stale demo panel reactivate a report blocked by the workspace', async () => {
  setDemoResponderLocationActive(reportId, false);
  const {version} = await readResponderLocation(reportId, true);
  render(<><ResponderLocationView {...{reportId}} active demo/><ResponderLocationEditor {...{reportId, expectedOwnerId}} active demo/></>);
  await expect(shareResponderLocation(reportId, true, version, {...marker(), confirmed: true}))
    .rejects.toMatchObject({code: 'INACTIVE_REPORT'});
});
