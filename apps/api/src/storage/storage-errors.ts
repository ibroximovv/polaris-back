// Classifying MinIO / network errors. No minio or config import: the global exception filter uses it.

/** What to check on the server for the common MinIO failures (shown in logs, never to clients). */
const STORAGE_ERROR_HINTS: Record<string, string> = {
  ECONNREFUSED: 'MinIO is not running or MINIO_ENDPOINT/MINIO_PORT point to the wrong place',
  ENOTFOUND: 'the MINIO_ENDPOINT host does not resolve',
  EAI_AGAIN: 'the MINIO_ENDPOINT host does not resolve',
  ETIMEDOUT: 'MinIO does not answer: check MINIO_ENDPOINT/MINIO_PORT and the firewall',
  ECONNRESET: 'the connection was dropped: check MINIO_USE_SSL matches the MinIO port',
  EPROTO: 'TLS mismatch: check MINIO_USE_SSL',
  InvalidAccessKeyId: 'MinIO rejects MINIO_ACCESS_KEY',
  SignatureDoesNotMatch: 'MinIO rejects MINIO_SECRET_KEY',
  AccessDenied: 'the MinIO user may not use the MINIO_BUCKET bucket',
  NoSuchBucket: 'the MINIO_BUCKET bucket is missing',
  XMinioStorageFull: 'the MinIO disk is full',
};

/** Error code of a MinIO / network error (`ECONNREFUSED`, `NoSuchBucket`...), if any. */
export function storageErrorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code ? code : undefined;
}

/**
 * One log line that says what went wrong and what to check, e.g.
 * `ECONNREFUSED (MinIO is not running or MINIO_ENDPOINT/MINIO_PORT point to the wrong place)`.
 */
export function describeStorageError(error: unknown): string {
  const code = storageErrorCode(error);
  const message = errorMessage(error);
  const text = code && code !== message ? `${code}: ${message}` : message;
  const tlsMismatch = /wrong version number|ssl/i.test(message);
  const hint = (code && STORAGE_ERROR_HINTS[code]) || (tlsMismatch ? STORAGE_ERROR_HINTS.EPROTO : undefined);
  return hint ? `${text} (${hint})` : text;
}

/** Network/config errors: the server's fault, not the request's (answer 503, not 400). */
const STORAGE_DOWN_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'ECONNRESET',
  'EPROTO',
  'InvalidAccessKeyId',
  'SignatureDoesNotMatch',
  'AccessDenied',
  'NoSuchBucket',
  'XMinioStorageFull',
  'XMinioServerNotInitialized',
  'ServiceUnavailable',
  'SlowDown',
]);

/** True when MinIO cannot serve any request right now (down, unreachable or misconfigured). */
export function isStorageDown(error: unknown): boolean {
  const code = storageErrorCode(error);
  return code !== undefined && STORAGE_DOWN_CODES.has(code);
}

/** Connection failures come as an AggregateError with an empty message; fall back to its code. */
function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.message || storageErrorCode(error) || error.name;
}
