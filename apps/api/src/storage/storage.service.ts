import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Client } from 'minio';
import { envs, type Envs } from '../config/envs';
import { generateFileName } from '../upload/multer.config';
import { describeStorageError, storageErrorCode } from './storage-errors';

export const MINIO_CLIENTS = Symbol('MINIO_CLIENTS');

/**
 * `internal` talks to MinIO from the server (upload, stat, delete). `public` only signs links
 * for browsers, so it is built for MINIO_PUBLIC_URL when MinIO is reached through another host.
 * Both have the region set, so signing never needs a network round trip.
 */
export interface MinioClients {
  internal: Client;
  public: Client;
}

type StorageEnvs = Pick<
  Envs,
  | 'MINIO_ENDPOINT'
  | 'MINIO_PORT'
  | 'MINIO_USE_SSL'
  | 'MINIO_ACCESS_KEY'
  | 'MINIO_SECRET_KEY'
  | 'MINIO_REGION'
  | 'MINIO_PUBLIC_URL'
>;

export function createMinioClients(config: StorageEnvs = envs): MinioClients {
  const credentials = { accessKey: config.MINIO_ACCESS_KEY, secretKey: config.MINIO_SECRET_KEY, region: config.MINIO_REGION };
  const internal = new Client({
    endPoint: config.MINIO_ENDPOINT,
    port: config.MINIO_PORT,
    useSSL: config.MINIO_USE_SSL,
    ...credentials,
  });
  if (!config.MINIO_PUBLIC_URL) return { internal, public: internal };
  const url = new URL(config.MINIO_PUBLIC_URL);
  const useSSL = url.protocol === 'https:';
  const publicClient = new Client({
    endPoint: url.hostname,
    port: url.port ? Number(url.port) : useSSL ? 443 : 80,
    useSSL,
    ...credentials,
  });
  return { internal, public: publicClient };
}

export interface UploadForm {
  url: string;
  fields: Record<string, string>;
  expires_at: Date;
}

export interface SignedUrl {
  url: string;
  expires_at: Date;
}

export interface StoredObject {
  size: number;
  mime_type: string | null;
}

export interface DownloadOptions {
  /** Forces a download with this file name (instead of showing it inline). */
  attachmentName?: string;
}

/** Object storage (MinIO). Files are private; browsers get short-lived signed links. */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  readonly bucket = envs.MINIO_BUCKET;

  /** Settled once the bucket is known to exist; reset after a failure so the next write tries again. */
  private bucketReady: Promise<void> | null = null;

  constructor(@Inject(MINIO_CLIENTS) private readonly clients: MinioClients) {}

  /** Creates the bucket when missing. MinIO being down must not stop the API from starting. */
  async onModuleInit(): Promise<void> {
    try {
      await this.ensureBucket();
    } catch (error) {
      this.logger.warn(`MinIO is not reachable, will retry on the next upload: ${describeStorageError(error)}`);
    }
  }

  /**
   * Makes sure the bucket exists. MinIO often starts after the API (docker compose, reboots), so a
   * failed check is not remembered: every write retries it until it succeeds once.
   */
  ensureBucket(): Promise<void> {
    this.bucketReady ??= this.createBucketIfMissing().catch((error: unknown) => {
      this.bucketReady = null;
      throw error;
    });
    return this.bucketReady;
  }

  /** Live check for the health endpoint: MinIO answers and the bucket exists. Never throws. */
  async isHealthy(timeoutMs = HEALTH_TIMEOUT_MS): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const check = this.clients.internal.bucketExists(this.bucket).then(
      (exists) => exists,
      () => false,
    );
    try {
      return await Promise.race([check, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async createBucketIfMissing(): Promise<void> {
    if (await this.clients.internal.bucketExists(this.bucket)) return;
    try {
      await this.clients.internal.makeBucket(this.bucket, envs.MINIO_REGION);
      this.logger.log(`Created bucket "${this.bucket}"`);
    } catch (error) {
      // Another API instance created it in the meantime.
      if (storageErrorCode(error) !== 'BucketAlreadyOwnedByYou') throw error;
    }
  }

  /** Runs a write after the bucket check; a vanished bucket is re-created on the next write. */
  private async write<T>(run: () => Promise<T>): Promise<T> {
    await this.ensureBucket();
    try {
      return await run();
    } catch (error) {
      if (storageErrorCode(error) === 'NoSuchBucket') this.bucketReady = null;
      throw error;
    }
  }

  /** `<prefix>/<random name>.<ext>`; the original name is never part of the key. */
  buildKey(prefix: string, originalName: string): string {
    return `${prefix.replace(/^\/+|\/+$/g, '')}/${generateFileName(originalName)}`;
  }

  async uploadFile(key: string, filePath: string, mimeType: string): Promise<void> {
    await this.write(() => this.clients.internal.fPutObject(this.bucket, key, filePath, { 'Content-Type': mimeType }));
  }

  /** Presigned POST form: the browser uploads straight to MinIO, limited to this key, type and size. */
  async createUploadForm(key: string, mimeType: string, maxSize: number): Promise<UploadForm> {
    // Signing works offline, but the browser's POST would fail on a missing bucket.
    await this.ensureBucket();
    const expiresAt = new Date(Date.now() + envs.STORAGE_UPLOAD_EXPIRES_IN * 1000);
    const policy = this.clients.public.newPostPolicy();
    policy.setBucket(this.bucket);
    policy.setKey(key);
    policy.setContentType(mimeType);
    policy.setContentLengthRange(1, maxSize);
    policy.setExpires(expiresAt);
    const { postURL, formData } = await this.clients.public.presignedPostPolicy(policy);
    const fields = Object.fromEntries(Object.entries(formData).map(([name, value]) => [name, String(value)]));
    return { url: postURL, fields, expires_at: expiresAt };
  }

  /** Size and type of a stored object, or null when it does not exist. */
  async stat(key: string): Promise<StoredObject | null> {
    try {
      const stat = await this.clients.internal.statObject(this.bucket, key);
      const contentType = stat.metaData?.['content-type'];
      return { size: stat.size, mime_type: typeof contentType === 'string' ? contentType : null };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  /** Short-lived GET link. Supports HTTP range requests, so videos can seek. */
  async getDownloadUrl(key: string, options: DownloadOptions = {}): Promise<SignedUrl> {
    const expiresIn = envs.STORAGE_URL_EXPIRES_IN;
    const headers = options.attachmentName
      ? { 'response-content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(options.attachmentName)}` }
      : undefined;
    const url = await this.clients.public.presignedGetObject(this.bucket, key, expiresIn, headers);
    return { url, expires_at: new Date(Date.now() + expiresIn * 1000) };
  }

  // --- Resumable (S3 multipart) uploads: the browser PUTs parts straight to MinIO ---

  /** Starts a multipart upload; returns the S3 upload id. */
  initMultipart(key: string, mimeType: string): Promise<string> {
    return this.write(() =>
      this.clients.internal.initiateNewMultipartUpload(this.bucket, key, { 'Content-Type': mimeType }),
    );
  }

  /** Signed PUT link for one part (1-based). The response ETag header must be kept by the client. */
  async presignPart(key: string, uploadId: string, partNumber: number): Promise<string> {
    return this.clients.public.presignedUrl('PUT', this.bucket, key, envs.STORAGE_UPLOAD_EXPIRES_IN, {
      partNumber: String(partNumber),
      uploadId,
    });
  }

  /** Parts already stored (to resume after a broken connection). */
  async listParts(key: string, uploadId: string): Promise<{ part: number; etag: string; size: number }[]> {
    const client = this.clients.internal as unknown as {
      listParts(bucket: string, key: string, uploadId: string): Promise<{ part: number; etag: string; size: number }[]>;
    };
    const parts = await client.listParts(this.bucket, key, uploadId);
    return parts.map((part) => ({ part: part.part, etag: part.etag, size: part.size }));
  }

  async completeMultipart(key: string, uploadId: string, parts: { part: number; etag: string }[]): Promise<void> {
    await this.clients.internal.completeMultipartUpload(this.bucket, key, uploadId, parts);
  }

  async abortMultipart(key: string, uploadId: string): Promise<void> {
    try {
      await this.clients.internal.abortMultipartUpload(this.bucket, key, uploadId);
    } catch (error) {
      this.logger.warn(`Could not abort multipart upload of "${key}": ${describeStorageError(error)}`);
    }
  }

  /** Downloads an object to a local file (for ffmpeg). */
  async downloadToFile(key: string, filePath: string): Promise<void> {
    await this.clients.internal.fGetObject(this.bucket, key, filePath);
  }

  /** Small text objects (HLS playlists). */
  async readText(key: string): Promise<string> {
    const stream = await this.clients.internal.getObject(this.bucket, key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    return Buffer.concat(chunks).toString('utf8');
  }

  /** Every object key under a prefix ("hls/v1/"). */
  async listKeys(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    const stream = this.clients.internal.listObjectsV2(this.bucket, prefix, true);
    for await (const item of stream as AsyncIterable<{ name?: string }>) {
      if (item.name) keys.push(item.name);
    }
    return keys;
  }

  /** Best effort removal of everything under a prefix. */
  async removePrefix(prefix: string): Promise<void> {
    try {
      await this.remove(await this.listKeys(prefix));
    } catch (error) {
      this.logger.warn(`Could not clean up "${prefix}": ${describeStorageError(error)}`);
    }
  }

  /** Best effort: a failed delete is logged, never thrown (the DB row is already gone). */
  async remove(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.clients.internal.removeObjects(this.bucket, keys);
    } catch (error) {
      this.logger.warn(`Could not delete ${keys.length} object(s) from "${this.bucket}": ${describeStorageError(error)}`);
    }
  }
}

const HEALTH_TIMEOUT_MS = 3000;

function isNotFound(error: unknown): boolean {
  const code = storageErrorCode(error);
  return code === 'NotFound' || code === 'NoSuchKey';
}
