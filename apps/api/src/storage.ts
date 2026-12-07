import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, mkdtemp, realpath, rename, rm, stat, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { PassThrough, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { AppError } from './errors.ts';

export interface StorageConfig {
  dataDir: string;
  s3?: { endpoint?: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; forcePathStyle?: boolean };
}
export interface Storage {
  kind: 'local' | 's3';
  putFile(key: string, path: string, mime: string): Promise<void>;
  materialize(key: string): Promise<{ path: string; cleanup: () => Promise<void> }>;
  open(key: string, range?: string): Promise<{ body: Readable; total: number; start: number; end: number; status: 200 | 206; mime: string }>;
  delete(key: string): Promise<void>;
}

function validateKey(key: string): void {
  if (typeof key !== 'string' || key.length > 1024 || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(key)
    || key.includes('..') || key.includes('\\') || key.split('/').some((part) => !part || part === '.' || part.length > 255 || part.endsWith('.') || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(part))) {
    throw new AppError('INVALID_STORAGE_KEY', 'The media storage key is invalid.', 400);
  }
}
function mimeFor(key: string): string {
  return key.startsWith('ready/') && key.endsWith('.mp4') ? 'video/mp4' : 'application/octet-stream';
}
function rangeError(): AppError { return new AppError('INVALID_RANGE', 'The requested byte range is not available.', 416); }
function selectRange(total: number, range?: string): { start: number; end: number; status: 200 | 206 } {
  if (range === undefined) return { start: 0, end: total - 1, status: 200 };
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2]) || total <= 0) throw rangeError();
  let start: number; let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) throw rangeError();
    start = Math.max(0, total - suffix); end = total - 1;
  } else {
    start = Number(match[1]); end = match[2] ? Number(match[2]) : total - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= total || start > end) throw rangeError();
    end = Math.min(end, total - 1);
  }
  return { start, end, status: 206 };
}
function storageError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const details = error as { code?: string; name?: string; $metadata?: { httpStatusCode?: number } } | null;
  if (details?.code === 'ENOENT' || details?.name === 'NoSuchKey' || details?.name === 'NotFound' || details?.$metadata?.httpStatusCode === 404) {
    return new AppError('NOT_FOUND', 'The requested media is not available.', 404);
  }
  if (details?.$metadata?.httpStatusCode === 416) return rangeError();
  return new AppError('STORAGE_ERROR', 'Private media storage is temporarily unavailable.', 503);
}
async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); } catch (error) { throw storageError(error); }
}
function privateStream(source: Readable): Readable {
  const output = new PassThrough();
  source.on('error', (error) => output.destroy(storageError(error)));
  output.on('close', () => source.destroy());
  source.pipe(output);
  return output;
}

function localStorage(dataDir: string): Storage {
  const root = resolve(dataDir, 'uploads');
  async function rootPath(): Promise<string> { await mkdir(root, { recursive: true, mode: 0o700 }); return await realpath(root); }
  async function localPath(key: string, writing = false): Promise<string> {
    validateKey(key);
    const canonicalRoot = await rootPath();
    const destination = join(canonicalRoot, ...key.split('/'));
    if (writing) {
      let parent = canonicalRoot;
      for (const part of key.split('/').slice(0, -1)) {
        parent = join(parent, part);
        try { await mkdir(parent, { mode: 0o700 }); }
        catch (error) { if ((error as { code?: string }).code !== 'EEXIST') throw error; }
        const info = await lstat(parent);
        if (!info.isDirectory() || info.isSymbolicLink()) throw new AppError('INVALID_STORAGE_KEY', 'The media storage key is invalid.', 400);
      }
    }
    const candidate = writing ? await realpath(dirname(destination)) : await realpath(destination);
    const inside = relative(canonicalRoot, candidate);
    if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) throw new AppError('INVALID_STORAGE_KEY', 'The media storage key is invalid.', 400);
    if (!writing && !(await lstat(destination)).isFile()) throw new AppError('NOT_FOUND', 'The requested media is not available.', 404);
    return destination;
  }
  return {
    kind: 'local',
    async putFile(key, source, _mime) {
      await guarded(async () => {
        const destination = await localPath(key, true);
        const temporary = join(dirname(destination), `.upload-${randomUUID()}`);
        try {
          await copyFile(source, temporary);
          await chmod(temporary, 0o600);
          await rename(temporary, destination);
        } finally { await rm(temporary, { force: true }).catch(() => undefined); }
      });
    },
    async materialize(key) {
      return await guarded(async () => ({ path: await localPath(key), cleanup: async () => {} }));
    },
    async open(key, range) {
      return await guarded(async () => {
        const path = await localPath(key);
        const total = (await stat(path)).size;
        const selected = selectRange(total, range);
        const body = total === 0 ? Readable.from([]) : createReadStream(path, { start: selected.start, end: selected.end });
        return { body: privateStream(body), total, ...selected, mime: mimeFor(key) };
      });
    },
    async delete(key) {
      validateKey(key);
      try { await unlink(await localPath(key)); }
      catch (error) { if (storageError(error).code !== 'NOT_FOUND') throw storageError(error); }
    },
  };
}

function s3Storage(config: NonNullable<StorageConfig['s3']>): Storage {
  const client = new S3Client({
    region: config.region, endpoint: config.endpoint, forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  const bucket = config.bucket;
  const storage: Storage = {
    kind: 's3',
    async putFile(key, path, _mime) {
      validateKey(key);
      await guarded(async () => {
        const file = await stat(path);
        const body = createReadStream(path);
        try { await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentLength: file.size, ContentType: mimeFor(key) })); }
        finally { body.destroy(); }
      });
    },
    async open(key, range) {
      validateKey(key);
      return await guarded(async () => {
        const metadata = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        const total = metadata.ContentLength;
        if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) throw new AppError('STORAGE_ERROR', 'Private media storage returned invalid metadata.', 503);
        const selected = selectRange(total, range);
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, ...(range !== undefined ? { Range: `bytes=${selected.start}-${selected.end}` } : {}) }));
        if (!(result.Body instanceof Readable)) throw new AppError('STORAGE_ERROR', 'Private media storage returned an invalid stream.', 503);
        return { body: privateStream(result.Body), total, ...selected, mime: mimeFor(key) };
      });
    },
    async materialize(key) {
      validateKey(key);
      return await guarded(async () => {
        const directory = await mkdtemp(join(tmpdir(), 'sahay-media-'));
        const path = join(directory, 'source.bin');
        try {
          const opened = await storage.open(key);
          await pipeline(opened.body, createWriteStream(path, { flags: 'wx', mode: 0o600 }));
          return { path, cleanup: async () => { await guarded(async () => { await rm(directory, { recursive: true, force: true }); }); } };
        } catch (error) {
          await rm(directory, { recursive: true, force: true }).catch(() => undefined);
          throw error;
        }
      });
    },
    async delete(key) {
      validateKey(key);
      await guarded(async () => { await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })); });
    },
  };
  return storage;
}

export function createStorage(config: StorageConfig): Storage {
  return config.s3 ? s3Storage(config.s3) : localStorage(config.dataDir);
}
