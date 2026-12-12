const resourceCodes = new Set([
  'ENOSPC','EDQUOT','EMFILE','ENFILE','ENOMEM','EIO','EBUSY','EAGAIN','EACCES','EPERM','EROFS',
]);

export function isRetryableWorkError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const {retryable,code} = error as {retryable?:unknown;code?:unknown};
  return retryable === true || (typeof code === 'string' && resourceCodes.has(code));
}
