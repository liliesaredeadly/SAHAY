import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {SupabaseClient} from '@supabase/supabase-js';
import {processJob, type ClaimedJob} from '../services/process-job';
import {processAttachment} from '../domains/media/processing';
import type {AIProvider} from '../packages/core/src/types';

vi.mock('../domains/media/processing', () => ({processAttachment: vi.fn()}));

const privateDetail = 'Synthetic private source 9876543210 https://private.example/token?secret=fixture';
let directory: string;
let consoleError: ReturnType<typeof vi.spyOn>;
const network = vi.fn(() => {throw new Error('No network is allowed in this worker fixture.');});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', network);
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  directory = await mkdtemp(join(tmpdir(), 'sahay-processed-cleanup-'));
  const path = join(directory, 'processed.mp4');
  await writeFile(path, 'clip');
  vi.mocked(processAttachment).mockResolvedValue({
    path, mime: 'video/mp4', bytes: 4, durationSeconds: 1, frames: [], audioPath: null,
  });
});

afterEach(async () => {
  expect(network).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await rm(directory, {recursive: true, force: true});
});

type WriteState = 'rejected' | 'committed' | 'confirmed_after_lost_response' | 'ambiguous';
function fixture(state: WriteState = 'rejected') {
  const owner = crypto.randomUUID(), reportId = crypto.randomUUID(), mediaId = crypto.randomUUID();
  const asset = {
    id: mediaId, report_id: reportId, created_by: owner, kind: 'video', status: 'processing',
    mime: 'video/mp4', bytes: 4, storage_path: `${owner}/${reportId}/${mediaId}/source`, filename: privateDetail,
  };
  const job: ClaimedJob = {
    id: crypto.randomUUID(), report_id: reportId, attempts: 3, retry_count: 1, worker_id: 'synthetic-worker',
    report: {id: reportId, created_by: owner, original_text: privateDetail, reported_location: null}, media: [asset],
  };
  const upload = vi.fn(async (_path: string, _bytes: Uint8Array, _options: Record<string, unknown>) => ({error: null}));
  const remove = vi.fn< (paths: string[]) => Promise<{error: unknown}> >(async () => ({error: null}));
  const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    if (name === 'update_processed_media' && args?.p_processed_path && state !== 'committed') {
      return {data: null, error: {code: state === 'rejected' ? '23514' : '08006', message: privateDetail}};
    }
    return {data: name === 'finish_processing_job' ? {applied: true} : true, error: null};
  });
  const lookup = vi.fn(async () => state === 'confirmed_after_lost_response'
    ? {data: {processed_path: upload.mock.calls[0]?.[0], status: 'ready'}, error: null}
    : {data: null, error: {code: '08006', message: privateDetail}});
  const db = {
    rpc,
    from: vi.fn(() => ({select: () => ({eq: () => ({maybeSingle: lookup})})})),
    storage: {from: vi.fn(() => ({download: async () => ({data: new Blob(['clip']), error: null}), upload, remove}))},
  } as unknown as SupabaseClient;
  const provider: AIProvider = {
    name: 'fixture', model: 'fixture', configured: false, supportsVideo: false,
    generate: vi.fn(async () => {throw new Error('No model calls are allowed.');}),
  };
  return {job, asset, db, rpc, remove, upload, lookup, provider};
}

function expectSafeCleanupEvent(job: ClaimedJob) {
  const entries = consoleError.mock.calls.map((call: readonly unknown[]) => JSON.parse(String(call[0])));
  expect(entries).toEqual([{
    at: expect.any(String), level: 'error', event: 'processed_media_cleanup_failed',
    jobId: job.id, generation: job.attempts,
  }]);
  const serialized = JSON.stringify(entries);
  expect(serialized).not.toContain(privateDetail);
  expect(serialized).not.toContain(job.report_id);
  expect(serialized).not.toContain(job.report.created_by);
  expect(serialized).not.toContain('incident-media-processed');
}

it.each(['returned', 'thrown'] as const)('observes %s cleanup failures without losing the original manual-review outcome', async failure => {
  const f = fixture();
  if (failure === 'returned') f.remove.mockResolvedValue({error: {message: privateDetail, token: privateDetail}});
  else f.remove.mockRejectedValue(Object.assign(new Error(privateDetail), {stack: privateDetail}));

  await processJob(f.db, f.job, f.provider);

  expectSafeCleanupEvent(f.job);
  expect(f.remove).toHaveBeenCalledExactlyOnceWith([f.upload.mock.calls[0]?.[0]]);
  expect(f.remove.mock.calls[0][0]).not.toContain(f.asset.storage_path);
  expect(f.rpc).toHaveBeenCalledWith('finish_processing_job', expect.objectContaining({
    p_error: null,
    p_result: expect.objectContaining({flags: expect.arrayContaining(['media_requires_review', 'processed_media_cleanup_requires_review'])}),
  }));
  expect(f.rpc.mock.calls.some(([name]) => name === 'retry_processing_job')).toBe(false);
  expect(f.provider.generate).not.toHaveBeenCalled();
});

it('does not flag successful cleanup and still preserves the original media-validation result', async () => {
  const f = fixture();
  await processJob(f.db, f.job, f.provider);
  expect(f.remove).toHaveBeenCalledExactlyOnceWith([f.upload.mock.calls[0]?.[0]]);
  expect(consoleError).not.toHaveBeenCalled();
  const finish = f.rpc.mock.calls.find(([name]) => name === 'finish_processing_job')?.[1];
  expect(finish).toMatchObject({p_error: null, p_result: {flags: expect.arrayContaining(['media_requires_review'])}});
  expect((finish?.p_result as {flags: string[]}).flags).not.toContain('processed_media_cleanup_requires_review');
});

it.each(['committed', 'confirmed_after_lost_response', 'ambiguous'] as const)('never deletes evidence after a %s media save', async state => {
  const f = fixture(state);
  await processJob(f.db, f.job, f.provider);
  expect(f.upload).toHaveBeenCalledTimes(1);
  expect(f.remove).not.toHaveBeenCalled();
  expect(consoleError).not.toHaveBeenCalled();
  if (state === 'committed') {
    expect(f.lookup).not.toHaveBeenCalled();
    expect(f.rpc).toHaveBeenCalledWith('finish_processing_job', expect.objectContaining({p_error: null}));
  } else {
    expect(f.lookup).toHaveBeenCalledTimes(1);
    expect(f.rpc).toHaveBeenCalledWith('retry_processing_job', expect.objectContaining({p_job_id: f.job.id, p_attempt: 3}));
    expect(f.rpc.mock.calls.some(([name]) => name === 'finish_processing_job')).toBe(false);
  }
});

it.each(['retry', 'fenced'] as const)('observes cleanup failure while preserving the original %s outcome', async outcome => {
  const f = fixture();
  f.remove.mockResolvedValue({error: {message: privateDetail}});
  if (outcome === 'retry') {
    f.upload.mockRejectedValue(Object.assign(new Error(privateDetail), {retryable: true}));
  } else {
    let lost = false;
    f.rpc.mockImplementation(async name => ({data: name !== 'heartbeat_processing_job' || !lost, error: null}));
    f.upload.mockImplementation(async () => {lost = true; return {error: null};});
  }
  await processJob(f.db, f.job, f.provider);
  expectSafeCleanupEvent(f.job);
  expect(f.remove).toHaveBeenCalledExactlyOnceWith([f.upload.mock.calls[0]?.[0]]);
  expect(f.rpc.mock.calls.some(([name]) => name === 'finish_processing_job' || name === 'update_processed_media')).toBe(false);
  if (outcome === 'retry') {
    expect(f.rpc).toHaveBeenCalledWith('retry_processing_job', expect.objectContaining({p_job_id: f.job.id, p_attempt: 3}));
  } else {
    expect(f.rpc.mock.calls.some(([name]) => name === 'retry_processing_job')).toBe(false);
  }
});

it('does not replace the processing outcome when the cleanup log sink itself fails', async () => {
  const f = fixture();
  f.remove.mockResolvedValue({error: {message: privateDetail}});
  consoleError.mockImplementation(() => {throw new Error('Synthetic logging outage');});
  await expect(processJob(f.db, f.job, f.provider)).resolves.toBeUndefined();
  expect(f.rpc).toHaveBeenCalledWith('finish_processing_job', expect.objectContaining({
    p_error: null, p_result: expect.objectContaining({flags: expect.arrayContaining(['processed_media_cleanup_requires_review'])}),
  }));
});
