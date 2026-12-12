import {beforeEach, expect, it, vi} from 'vitest';
import {POST as submitBulk} from '../app/api/reports/bulk/route';
import {POST as review} from '../app/api/incidents/[id]/actions/route';
import {GET as playback} from '../app/api/media/[id]/route';
import {GET as feed} from '../app/api/incidents/route';
import {GET as detail} from '../app/api/incidents/[id]/route';
import {GET as audit} from '../app/api/incidents/[id]/audit/route';

const {rpc, from, storage, auth} = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), storage: vi.fn(), auth: vi.fn(),
}));
vi.mock('../lib/security/http', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/security/http')>(),
  authenticated: auth,
}));

const id = '84ae8291-d2f6-48eb-a79e-42a762b25faf';
const context = {params: Promise.resolve({id})};
const origin = 'http://localhost';

function post(path: string, body: unknown) {
  return new Request(origin + path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: origin, 'Idempotency-Key': id},
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({db: {rpc, from, storage: {from: storage}}, profile: {role: 'operator'}});
});

it('denies the citizen role access to operational routes before querying incidents', async () => {
  auth.mockResolvedValue({db: {rpc, from}, profile: {role: 'citizen'}});
  const req = new Request(origin+'/api/incidents');
  for (const response of [await feed(req), await detail(req,context), await audit(req,context)]) {
    expect(response.status).toBe(403);
  }
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});

it('bulk intake preserves exact sources for restricted SQL admission, item positions and replay keys', async () => {
  const input = {messages: ['Need water 9876543210', ' ', 'Need water 9876543210'], region: 'MH'};
  rpc.mockResolvedValue({data: {accepted: [{index: 0}, {index: 2}], errors: []}, error: null});
  const response = await submitBulk(post('/api/reports/bulk', input));
  expect(response.status).toBe(202);
  expect(await response.json()).toMatchObject({accepted: [{index: 0}, {index: 2}], errors: [{index: 1}]});
  const [rpcName, {p_reports: rows}] = rpc.mock.calls[0];
  expect(rpcName).toBe('submit_reports');
  expect(rows[0]).toMatchObject({region: 'MH', text: 'Need water 9876543210'});
  expect(rows[2]).toBeUndefined();
  expect(rows[1].idempotency_key).not.toBe(rows[0].idempotency_key);
  await submitBulk(post('/api/reports/bulk', input));
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
});

it('accepts 100 full-length multilingual reports through the bulk route', async () => {
  const message = 'पानी बढ़ रहा है। '.repeat(800).slice(0, 12_000);
  const messages = Array.from({length: 100}, () => message);
  expect(message).toHaveLength(12_000);
  rpc.mockResolvedValue({data: {accepted: [], errors: []}, error: null});

  const response = await submitBulk(post('/api/reports/bulk', {messages, region: 'WB'}));

  expect(response.status).toBe(202);
  const [functionName, {p_reports: reports}] = rpc.mock.calls[0];
  expect(functionName).toBe('submit_reports');
  expect(reports).toHaveLength(100);
  expect(reports[99]).toMatchObject({index: 99, text: message, region: 'WB'});
});

it('review rejects field viewers and forwards the operator version and masked changes', async () => {
  const input = {version: 3, action: 'edit', changes: {reportedLocation: 'School 9876543210'}, notes: 'Called 9876543210'};
  auth.mockResolvedValueOnce({db: {rpc}, profile: {role: 'field_viewer'}});
  expect((await review(post('/api/incidents/' + id + '/actions', input), context)).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValue({data: null, error: {message: 'stale version'}});
  expect((await review(post('/api/incidents/' + id + '/actions', input), context)).status).toBe(409);
  expect(rpc).toHaveBeenCalledWith('review_incident', {
    p_incident_id: id, p_version: 3, p_action: 'edit',
    p_changes: {reported_location: 'School [PHONE]'}, p_notes: 'Called [PHONE]',
  });
});

it('playback signs a processed object only after the visible asset is ready', async () => {
  const maybeSingle = vi.fn().mockResolvedValueOnce({data: {status: 'pending'}, error: null})
    .mockResolvedValueOnce({data: {status: 'ready', processed_path: 'example.mp4'}, error: null});
  from.mockReturnValue({select: () => ({eq: () => ({maybeSingle})})});
  const sign = vi.fn().mockResolvedValue({data: {signedUrl: 'https://example.test/clip'}, error: null});
  storage.mockReturnValue({createSignedUrl: sign});
  const req = new Request(origin + '/api/media/' + id);
  expect((await playback(req, context)).status).toBe(409);
  expect(storage).not.toHaveBeenCalled();
  expect(await (await playback(req, context)).json()).toEqual({url: 'https://example.test/clip', expiresIn: 120});
  expect(storage).toHaveBeenCalledWith('incident-media-processed');
  expect(sign).toHaveBeenCalledWith('example.mp4', 120);
});
