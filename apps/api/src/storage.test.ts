import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { PassThrough, type Readable } from 'node:stream';
import { createStorage } from './storage.ts';
import { AppError } from './errors.ts';

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return { ...actual, createReadStream: vi.fn(actual.createReadStream) };
});

let directory: string;
let source: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sahay-storage-test-'));
  source = join(directory, 'source.bin');
  await writeFile(source, '0123456789');
});
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });
async function text(body: Readable) {
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString();
}

describe('local private storage', () => {
  it('persists bytes across instances and keeps raw files as octet streams', async () => {
    await createStorage({ dataDir: directory }).putFile('raw/report.mp4', source, 'video/mp4');
    const reopened = createStorage({ dataDir: directory });
    expect(reopened.kind).toBe('local');
    const opened = await reopened.open('raw/report.mp4');
    expect(opened).toMatchObject({ total: 10, start: 0, end: 9, status: 200, mime: 'application/octet-stream' });
    expect(await text(opened.body)).toBe('0123456789');
  });
  it('materializes local data without deleting persisted bytes during cleanup', async () => {
    const storage = createStorage({ dataDir: directory });
    await storage.putFile('ready/report.mp4', source, 'video/mp4');
    const materialized = await storage.materialize('ready/report.mp4');
    expect(materialized.path).toBe(await realpath(resolve(directory, 'uploads', 'ready', 'report.mp4')));
    await materialized.cleanup();
    expect(await readFile(materialized.path, 'utf8')).toBe('0123456789');
    const opened = await storage.open('ready/report.mp4');
    expect(opened.mime).toBe('video/mp4');
    await text(opened.body);
    await storage.delete('ready/report.mp4');
    await storage.delete('ready/report.mp4');
    await expect(storage.open('ready/report.mp4')).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });
  it.each([
    ['bytes=2-5', 2, 5, '2345'], ['bytes=7-', 7, 9, '789'],
    ['bytes=-3', 7, 9, '789'], ['bytes=8-99', 8, 9, '89'], ['bytes=-99', 0, 9, '0123456789'],
  ])('streams only the requested byte range %s', async (range, start, end, expected) => {
    const storage = createStorage({ dataDir: directory });
    await storage.putFile('ready/report.mp4', source, 'video/mp4');
    const opened = await storage.open('ready/report.mp4', range as string);
    expect(opened).toMatchObject({ status: 206, total: 10, start, end, mime: 'video/mp4' });
    expect(await text(opened.body)).toBe(expected);
  });
  it.each(['bytes=10-', 'bytes=5-2', 'bytes=-0', 'bytes=-', 'bytes=1-2,4-5', 'items=1-2', 'bytes=9007199254740992-', 'nonsense'])('rejects unsupported ranges: %s', async (range) => {
    const storage = createStorage({ dataDir: directory });
    await storage.putFile('ready/report.mp4', source, 'video/mp4');
    await expect(storage.open('ready/report.mp4', range)).rejects.toMatchObject({ code: 'INVALID_RANGE', status: 416 });
  });
  it.each(['../outside', 'raw/../../outside', '/absolute', 'C:/outside', 'raw\\outside', 'raw//outside', 'raw/./outside', 'raw/%2e%2e/outside', 'raw/NUL.mp4', 'raw/test..mp4', 'raw/report\n'])('rejects unsafe keys for every operation: %s', async (key) => {
    const storage = createStorage({ dataDir: directory });
    for (const operation of [() => storage.putFile(key, source, 'video/mp4'), () => storage.open(key), () => storage.materialize(key), () => storage.delete(key)]) {
      await expect(operation()).rejects.toMatchObject({ code: 'INVALID_STORAGE_KEY', status: 400 });
    }
  });
  it('sanitizes missing-file failures without revealing paths', async () => {
    const error = await createStorage({ dataDir: directory }).materialize('raw/missing.bin').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(String(error)).not.toContain(directory);
    expect(error).not.toHaveProperty('cause');
  });
  it('does not create directories through symlink parents outside the upload root', async () => {
    const outside = join(directory, 'outside');
    await mkdir(outside);
    await mkdir(join(directory, 'uploads'));
    await symlink(outside, join(directory, 'uploads', 'raw'), 'junction');
    await expect(createStorage({ dataDir: directory }).putFile('raw/nested/report.bin', source, 'application/octet-stream')).rejects.toMatchObject({ code: 'INVALID_STORAGE_KEY' });
    await expect(stat(join(outside, 'nested'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('sanitizes asynchronous file-stream failures after open returns', async () => {
    const storage = createStorage({ dataDir: directory });
    await storage.putFile('ready/report.mp4', source, 'video/mp4');
    const failedSource = new PassThrough();
    vi.mocked(createReadStream).mockImplementationOnce(() => failedSource as unknown as ReturnType<typeof createReadStream>);
    const opened = await storage.open('ready/report.mp4');
    const consuming = text(opened.body);
    failedSource.destroy(new Error(`Could not read private file ${directory}`));
    const error = await consuming.catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: 'STORAGE_ERROR', status: 503 });
    expect(String(error)).not.toContain(directory);
    expect(error).not.toHaveProperty('cause');
  });
});

it('uses signed private S3 commands, ranged streams, and disposable materialization', async () => {
  const calls: Array<{ method: string; path: string; authorization?: string; acl?: string; range?: string; contentType?: string }> = [];
  const bytes = Buffer.from('0123456789');
  const server = createServer(async (request, response) => {
    calls.push({ method: request.method!, path: request.url!, authorization: request.headers.authorization,
      acl: request.headers['x-amz-acl'] as string | undefined, range: request.headers.range, contentType: request.headers['content-type'] });
    if (request.method === 'PUT') {
      for await (const _chunk of request) { /* Drain the SDK upload. */ }
      response.writeHead(200, { ETag: '"fixture"' }).end();
    } else if (request.method === 'HEAD') response.writeHead(200, { 'content-length': bytes.length }).end();
    else if (request.method === 'GET') {
      const selected = request.headers.range ? bytes.subarray(2, 5) : bytes;
      response.writeHead(request.headers.range ? 206 : 200, { 'content-length': selected.length, ...(request.headers.range ? { 'content-range': 'bytes 2-4/10' } : {}) }).end(selected);
    } else if (request.method === 'DELETE') response.writeHead(204).end();
    else response.writeHead(500).end();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture server did not listen');
  try {
    const storage = createStorage({ dataDir: directory, s3: { endpoint: `http://127.0.0.1:${address.port}`, region: 'us-east-1', bucket: 'private-fixture', accessKeyId: 'fixture-access', secretAccessKey: 'fixture-secret', forcePathStyle: true } });
    expect(storage.kind).toBe('s3');
    await storage.putFile('raw/report.mp4', source, 'video/mp4');
    const opened = await storage.open('ready/report.mp4', 'bytes=2-4');
    expect(opened).toMatchObject({ status: 206, total: 10, start: 2, end: 4, mime: 'video/mp4' });
    expect(await text(opened.body)).toBe('234');
    const materialized = await storage.materialize('raw/report.mp4');
    expect(await readFile(materialized.path, 'utf8')).toBe('0123456789');
    await materialized.cleanup();
    await expect(readFile(materialized.path)).rejects.toMatchObject({ code: 'ENOENT' });
    await storage.delete('raw/report.mp4');
    expect(calls.every((call) => call.authorization?.startsWith('AWS4-HMAC-SHA256 '))).toBe(true);
    expect(calls.every((call) => call.acl === undefined)).toBe(true);
    expect(calls.find((call) => call.method === 'PUT')?.contentType).toBe('application/octet-stream');
    expect(calls.find((call) => call.method === 'GET' && call.range)?.range).toBe('bytes=2-4');
    expect(calls.every((call) => call.path.startsWith('/private-fixture/'))).toBe(true);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done()));
  }
});
