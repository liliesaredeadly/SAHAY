import {afterEach,beforeEach, expect, it, vi} from 'vitest';
import {ProviderError} from '../packages/core/src/provider';
import {processJob, type ClaimedJob} from '../services/process-job';

vi.mock('../domains/media/processing', () => ({processAttachment: async () => ({
  path: 'unused-ready-image', mime: 'image/jpeg', bytes: 4, durationSeconds: null,
  frames: [{dataUrl: 'data:image/jpeg;base64,AAAA', atSeconds: null}], audioPath: null, hasAudio: false,
})}));

beforeEach(()=>vi.stubEnv('AI_MAX_CALLS','25'));
afterEach(() => {vi.restoreAllMocks();vi.unstubAllEnvs();});

const job: ClaimedJob = {
  id: '11111111-1111-4111-8111-111111111111', report_id: '22222222-2222-4222-8222-222222222222',
  attempts: 4, retry_count: 1, worker_id: 'fixture-worker',
  report: {original_text: 'Need water', reported_location: null}, media: [],
};

async function failJob(error: ProviderError, withImage = false) {
  const output = vi.spyOn(console, 'error').mockImplementation(() => {});
  const rpc = vi.fn(async (name: string, _args?: Record<string, unknown>) => ({
    data: name === 'heartbeat_processing_job' ? true : {applied: true}, error: null,
  }));
  const provider = {name: 'meta', model: 'fixture', configured: true, supportsVideo: true,
    generate: vi.fn(async () => {throw error;})};
  const owner = '33333333-3333-4333-8333-333333333333', media = '44444444-4444-4444-8444-444444444444';
  const input = withImage ? {...job, report: {...job.report, created_by: owner}, media: [{
    id: media, report_id: job.report_id, kind: 'image', status: 'ready', mime: 'image/jpeg', bytes: 4,
    processed_path: `${owner}/${job.report_id}/${media}/source.jpg`,
  }]} : job;
  const storage = {from: () => ({download: async () => ({data: new Blob(['safe']), error: null})})};
  await processJob({rpc, storage} as never, input, provider);
  return {rpc, entries: output.mock.calls.map(([entry]) => JSON.parse(String(entry)))};
}

it('logs only safe provider metadata for extraction and translation without changing fallback completion', async () => {
  const secret = 'fixture-secret-source-payload-key';
  const error = new ProviderError('UPSTREAM_ERROR', secret, false, 403);
  Object.assign(error, {stack: secret, cause: {credential: secret}, headers: {Authorization: secret}, payload: secret});
  const {rpc, entries} = await failJob(error);
  expect(entries).toEqual(['extraction', 'translation'].map(stage => ({
    at: expect.any(String), level: 'error', event: 'ai_request_failed',
    jobId: '11111111-1111-4111-8111-111111111111', generation: 4,
    stage, code: 'UPSTREAM_ERROR', status: 403, retryable: false, hasImages: false,
  })));
  expect(JSON.stringify(entries)).not.toContain(secret);
  expect(rpc).toHaveBeenCalledWith('finish_processing_job', expect.objectContaining({
    p_error: null, p_result: expect.objectContaining({flags: expect.arrayContaining(['ai_failed', 'translation_requires_review'])}),
  }));
  expect(rpc.mock.calls.some(([name]) => name === 'retry_processing_job')).toBe(false);
});

it('identifies image extraction failures without labeling text-only translation as image input', async () => {
  const {entries} = await failJob(new ProviderError('UPSTREAM_ERROR', 'fixture-private-image-detail', false, 400), true);
  expect(entries).toEqual([
    expect.objectContaining({stage: 'extraction', hasImages: true, code: 'UPSTREAM_ERROR', status: 400}),
    expect.objectContaining({stage: 'translation', hasImages: false, code: 'UPSTREAM_ERROR', status: 400}),
  ]);
  expect(JSON.stringify(entries)).not.toContain('fixture-private');
});

it.each([99, 600, 403.5, NaN])('omits invalid HTTP status %s and redacts unknown error codes', async status => {
  const {entries} = await failJob(new ProviderError('fixture-private-code', 'fixture-private-message', false, status));
  expect(entries).toHaveLength(2);
  for (const entry of entries) {
    expect(entry.code).toBe('UNKNOWN_ERROR');
    expect(entry).not.toHaveProperty('status');
  }
  expect(JSON.stringify(entries)).not.toContain('fixture-private');
});

it('records retryable provider failure while preserving the existing bounded retry path', async () => {
  const {rpc, entries} = await failJob(new ProviderError('NETWORK_ERROR', 'fixture-private-network-detail', true));
  expect(entries).toEqual([expect.objectContaining({
    stage: 'extraction', code: 'NETWORK_ERROR', retryable: true, hasImages: false,
  })]);
  expect(rpc).toHaveBeenCalledWith('retry_processing_job', expect.objectContaining({p_job_id: job.id, p_attempt: 4}));
  expect(rpc.mock.calls.some(([name]) => name === 'finish_processing_job')).toBe(false);
  expect(JSON.stringify(entries)).not.toContain('fixture-private');
});
