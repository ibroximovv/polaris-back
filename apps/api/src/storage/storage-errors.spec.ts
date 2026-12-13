import { describeStorageError, isStorageDown, storageErrorCode } from './storage-errors';

const withCode = (error: Error, code: string): Error => Object.assign(error, { code });

describe('storageErrorCode', () => {
  it('reads a string code and ignores the rest', () => {
    expect(storageErrorCode(withCode(new Error('x'), 'NoSuchKey'))).toBe('NoSuchKey');
    expect(storageErrorCode(new Error('x'))).toBeUndefined();
    expect(storageErrorCode(null)).toBeUndefined();
    expect(storageErrorCode('boom')).toBeUndefined();
  });
});

describe('describeStorageError', () => {
  it('names the code and what to check for a refused connection with an empty message', () => {
    const error = withCode(new AggregateError([], ''), 'ECONNREFUSED');
    expect(describeStorageError(error)).toBe(
      'ECONNREFUSED (MinIO is not running or MINIO_ENDPOINT/MINIO_PORT point to the wrong place)',
    );
  });

  it('keeps the message and adds a hint for wrong credentials', () => {
    const error = withCode(new Error('The Access Key Id you provided does not exist'), 'InvalidAccessKeyId');
    expect(describeStorageError(error)).toBe(
      'InvalidAccessKeyId: The Access Key Id you provided does not exist (MinIO rejects MINIO_ACCESS_KEY)',
    );
  });

  it('spots a TLS mismatch from the message', () => {
    expect(describeStorageError(new Error('wrong version number'))).toContain('MINIO_USE_SSL');
  });

  it('returns the plain message for unknown errors', () => {
    expect(describeStorageError(new Error('boom'))).toBe('boom');
    expect(describeStorageError('text')).toBe('text');
  });
});

describe('isStorageDown', () => {
  it('is true for network and configuration errors', () => {
    expect(isStorageDown(withCode(new Error(''), 'ECONNREFUSED'))).toBe(true);
    expect(isStorageDown(withCode(new Error('x'), 'NoSuchBucket'))).toBe(true);
    expect(isStorageDown(withCode(new Error('x'), 'SignatureDoesNotMatch'))).toBe(true);
  });

  it('is false for request errors and plain errors', () => {
    expect(isStorageDown(withCode(new Error('x'), 'InvalidPart'))).toBe(false);
    expect(isStorageDown(withCode(new Error('x'), 'NoSuchKey'))).toBe(false);
    expect(isStorageDown(new Error('boom'))).toBe(false);
  });
});
