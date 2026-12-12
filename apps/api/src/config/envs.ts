import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { LogLevel } from '@nestjs/common';

/**
 * Single source of truth for every environment variable the API reads.
 *
 * - Add new variables here (and to `.env.example`), never read `process.env` elsewhere.
 * - All values are parsed and validated once at startup; an invalid config fails fast
 *   with a list of every problem instead of crashing later at runtime.
 */

export const NODE_ENVS = ['development', 'production', 'test'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

/** Ordered from most to least severe. LOG_LEVEL enables its level and everything above it. */
export const LOG_LEVELS = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'] as const satisfies readonly LogLevel[];

export const LOG_FORMATS = ['pretty', 'json'] as const;

/** `log` only writes messages to the app log (development); `eskiz` sends real SMS via notify.eskiz.uz. */
export const SMS_PROVIDERS = ['log', 'eskiz'] as const;
export type SmsProvider = (typeof SMS_PROVIDERS)[number];

/** `log` writes pushes to the app log (development); `fcm` sends through Firebase Cloud Messaging (web, Android, iOS). */
export const PUSH_PROVIDERS = ['log', 'fcm'] as const;
export type PushProvider = (typeof PUSH_PROVIDERS)[number];
export type LogFormat = (typeof LOG_FORMATS)[number];

export interface Envs {
  NODE_ENV: NodeEnv;
  isProduction: boolean;
  isDevelopment: boolean;
  isTest: boolean;

  // HTTP
  HOST: string;
  PORT: number;
  API_PREFIX: string;
  /** `['*']` allows any origin. */
  CORS_ORIGINS: string[];
  /** Express "trust proxy": false, true, or the number of proxy hops (needed for real client IPs behind nginx). */
  TRUST_PROXY: boolean | number;

  // Rate limiting (per client IP, in memory per instance)
  RATE_LIMIT_ENABLED: boolean;
  /** Window, seconds. */
  RATE_LIMIT_TTL: number;
  /** Requests per window for ordinary routes. */
  RATE_LIMIT_MAX: number;
  /** Requests per window for sign-in, registration and SMS code routes. */
  RATE_LIMIT_AUTH_MAX: number;

  // Logging
  LOG_LEVEL: LogLevel;
  LOG_FORMAT: LogFormat;
  LOG_COLORS: boolean;
  LOG_HTTP_REQUESTS: boolean;

  // Swagger
  SWAGGER_ENABLED: boolean;
  SWAGGER_PATH: string;
  SWAGGER_TITLE: string;
  SWAGGER_VERSION: string;

  // File uploads (multer)
  UPLOAD_DIR: string;
  UPLOAD_MAX_FILE_SIZE_MB: number;
  UPLOAD_MAX_FILES: number;
  /** Exact types (`image/png`) or wildcards (`image/*`). Empty list allows everything. */
  UPLOAD_ALLOWED_MIME_TYPES: string[];

  // Object storage (MinIO, S3 compatible)
  MINIO_ENDPOINT: string;
  MINIO_PORT: number;
  MINIO_USE_SSL: boolean;
  MINIO_ACCESS_KEY: string;
  MINIO_SECRET_KEY: string;
  MINIO_BUCKET: string;
  MINIO_REGION: string;
  /** Origin browsers use to reach MinIO (`https://cdn.example.com`). Signed links are built for it. */
  MINIO_PUBLIC_URL: string | undefined;
  /** Lifetime of signed download links, seconds. */
  STORAGE_URL_EXPIRES_IN: number;
  /** Lifetime of presigned upload forms, seconds. */
  STORAGE_UPLOAD_EXPIRES_IN: number;
  /** Largest lesson media file (video, image, document). */
  MEDIA_MAX_FILE_SIZE_MB: number;
  /** Allowed lesson media types; same syntax as UPLOAD_ALLOWED_MIME_TYPES. */
  MEDIA_ALLOWED_MIME_TYPES: string[];

  /** Part size of resumable uploads, MB (S3 minimum is 5). */
  UPLOAD_PART_SIZE_MB: number;
  /** Largest assignment video a student may upload. */
  SUBMISSION_MAX_FILE_SIZE_MB: number;

  // Video processing (ffmpeg)
  FFMPEG_PATH: string;
  FFPROBE_PATH: string;
  /** Scratch space for downloads and transcoding; files are removed after each job. */
  MEDIA_TMP_DIR: string;
  /** Transcode uploaded lesson videos to HLS. */
  HLS_ENABLED: boolean;
  /** Output height cap (smaller videos keep their size). */
  HLS_MAX_HEIGHT: number;
  /** Segment length, seconds. */
  HLS_SEGMENT_SECONDS: number;

  // Redis / background jobs (BullMQ)
  REDIS_HOST: string;
  REDIS_PORT: number;
  REDIS_PASSWORD: string | undefined;
  REDIS_DB: number;
  JOBS_PREFIX: string;
  /** When false this process only enqueues jobs; workers do not pick anything up. */
  JOBS_WORKER_ENABLED: boolean;
  JOBS_CONCURRENCY: number;
  JOBS_ATTEMPTS: number;
  JOBS_BACKOFF_MS: number;
  /** Registers the scheduled (cron) jobs on start. Keep it on for exactly one deployment. */
  CRON_ENABLED: boolean;
  /** IANA time zone the cron patterns are read in. */
  CRON_TIMEZONE: string;
  /** Cron pattern of the daily maintenance run (cleanup + certificate sweep). */
  MAINTENANCE_CRON: string;
  /** PENDING uploads older than this are deleted with their files, seconds. */
  PENDING_UPLOAD_TTL: number;

  // Database (PostgreSQL + Prisma)
  DATABASE_URL: string;

  // Auth (JWT)
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  /** Lifetime in seconds. */
  JWT_ACCESS_EXPIRES_IN: number;
  /** Lifetime in seconds. */
  JWT_REFRESH_EXPIRES_IN: number;

  // SMS (one-time codes)
  SMS_PROVIDER: SmsProvider;
  ESKIZ_BASE_URL: string;
  ESKIZ_EMAIL: string | undefined;
  ESKIZ_PASSWORD: string | undefined;
  /** Sender name or short number approved in the Eskiz cabinet. */
  ESKIZ_FROM: string;
  /** SMS text for codes; must match a template approved by Eskiz. `{code}` is replaced. */
  SMS_OTP_TEMPLATE: string;
  OTP_LENGTH: number;
  /** Code lifetime, seconds. */
  OTP_TTL: number;
  /** Minimum pause between two codes to the same phone, seconds. */
  OTP_RESEND_INTERVAL: number;
  /** Wrong guesses after which a code stops working. */
  OTP_MAX_ATTEMPTS: number;

  // Push notifications (Firebase Cloud Messaging, HTTP v1 with a service account)
  PUSH_PROVIDER: PushProvider;
  FCM_PROJECT_ID: string | undefined;
  FCM_CLIENT_EMAIL: string | undefined;
  /** PEM private key of the service account; "\n" sequences are turned into new lines. */
  FCM_PRIVATE_KEY: string | undefined;

  // Payments: Payme Merchant API (https://developer.help.paycom.uz/protokol-merchant-api/)
  /** Cash register (kassa) id from the Payme business cabinet. Without it checkout links cannot be built. */
  PAYME_MERCHANT_ID: string | undefined;
  /** Cash register key (test or production). Payme signs requests with Basic "Paycom:<key>"; without it every request is refused. */
  PAYME_KEY: string | undefined;
  /** Name of the `account` field set up for the cash register. */
  PAYME_ACCOUNT_FIELD: string;
  /** Checkout origin: https://checkout.test.paycom.uz (sandbox) or https://checkout.paycom.uz (production). */
  PAYME_CHECKOUT_URL: string;
  /** Where Payme sends the student back after paying (`c=` parameter). */
  PAYME_RETURN_URL: string | undefined;
  /** IKPU (MXIK) of the course service. When set, receipts are fiscalized through `detail`; otherwise the data loaded on the cash register is used. */
  PAYME_IKPU_CODE: string | undefined;
  /** Package code of the IKPU (tasnif.soliq.uz). Required together with PAYME_IKPU_CODE. */
  PAYME_PACKAGE_CODE: string | undefined;
  /** VAT percent of the receipt line (0 when not a VAT payer). */
  PAYME_VAT_PERCENT: number;
  /** Optional unit classifier code of the receipt line. */
  PAYME_UNITS: number | undefined;

  // Payments: Click Shop API (https://docs.click.uz/click-api-request/)
  /** Service id from the Click merchant cabinet. Without it Click links are not offered. */
  CLICK_SERVICE_ID: string | undefined;
  /** Merchant id from the Click merchant cabinet. */
  CLICK_MERCHANT_ID: string | undefined;
  /** Secret key of the service; Prepare/Complete are signed with it (md5). Without it every request is refused. */
  CLICK_SECRET_KEY: string | undefined;
  /** Optional merchant user id for the checkout link. */
  CLICK_MERCHANT_USER_ID: string | undefined;
  /** Click checkout page. */
  CLICK_CHECKOUT_URL: string;
  /** Where Click sends the student back; defaults to PAYME_RETURN_URL. */
  CLICK_RETURN_URL: string | undefined;

  // Payments: installments (BE-07, BE-12, BE-13)
  /** Days after the due date before an unpaid installment closes the course. */
  INSTALLMENT_GRACE_DAYS: number;
  /** Close the course while an installment is overdue (past the grace days). */
  INSTALLMENT_LOCK_OVERDUE: boolean;
  /** "Payment due soon" reminder this many days before the due date. */
  INSTALLMENT_REMIND_DAYS: number;
}

const DURATION_UNITS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
const MIN_SECRET_LENGTH = 32;

type Source = Record<string, string | undefined>;

class EnvReader {
  readonly errors: string[] = [];

  constructor(private readonly source: Source) {}

  private raw(key: string): string | undefined {
    const value = this.source[key]?.trim();
    return value === undefined || value === '' ? undefined : value;
  }

  string(key: string, fallback?: string): string {
    const value = this.raw(key) ?? fallback;
    if (value === undefined) {
      this.errors.push(`${key} is required`);
      return '';
    }
    return value;
  }

  optionalString(key: string): string | undefined {
    return this.raw(key);
  }

  int(key: string, fallback: number, { min, max }: { min?: number; max?: number } = {}): number {
    const value = this.raw(key);
    if (value === undefined) return fallback;
    const parsed = Number(value);
    if (!Number.isInteger(parsed)) {
      this.errors.push(`${key} must be an integer, got "${value}"`);
      return fallback;
    }
    if ((min !== undefined && parsed < min) || (max !== undefined && parsed > max)) {
      this.errors.push(`${key} must be between ${min ?? '-inf'} and ${max ?? 'inf'}, got ${parsed}`);
      return fallback;
    }
    return parsed;
  }

  bool(key: string, fallback: boolean): boolean {
    const value = this.raw(key)?.toLowerCase();
    if (value === undefined) return fallback;
    if (['true', '1', 'yes', 'on'].includes(value)) return true;
    if (['false', '0', 'no', 'off'].includes(value)) return false;
    this.errors.push(`${key} must be a boolean (true/false), got "${value}"`);
    return fallback;
  }

  oneOf<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
    const value = this.raw(key);
    if (value === undefined) return fallback;
    if ((allowed as readonly string[]).includes(value)) return value as T;
    this.errors.push(`${key} must be one of [${allowed.join(', ')}], got "${value}"`);
    return fallback;
  }

  /** Seconds, given as a plain number (`900`) or with a unit: `30s`, `15m`, `12h`, `7d`. */
  duration(key: string, fallbackSeconds: number): number {
    const value = this.raw(key);
    if (value === undefined) return fallbackSeconds;
    const match = /^(\d+)\s*([smhd]?)$/i.exec(value);
    const seconds = match ? Number(match[1]) * (DURATION_UNITS[match[2].toLowerCase()] ?? 1) : 0;
    if (seconds <= 0) {
      this.errors.push(`${key} must be a positive duration like 900, 15m, 12h or 7d, got "${value}"`);
      return fallbackSeconds;
    }
    return seconds;
  }

  secret(key: string, fallback?: string): string {
    const value = this.string(key, fallback);
    if (value !== '' && value.length < MIN_SECRET_LENGTH) {
      this.errors.push(`${key} must be at least ${MIN_SECRET_LENGTH} characters long`);
    }
    return value;
  }

  list(key: string, fallback: string[]): string[] {
    const value = this.raw(key);
    if (value === undefined) return fallback;
    return value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== '');
  }
}

function parseTrustProxy(value: string | undefined, errors: string[]): boolean | number {
  if (value === undefined) return false;
  const lower = value.toLowerCase();
  if (['true', 'yes', 'on'].includes(lower)) return true;
  if (['false', 'no', 'off'].includes(lower)) return false;
  const hops = Number(value);
  if (Number.isInteger(hops) && hops >= 0) return hops;
  errors.push(`TRUST_PROXY must be true, false or a number of proxy hops, got "${value}"`);
  return false;
}

/** Pure parser, exported for tests. Throws one error listing every invalid variable. */
export function parseEnvs(source: Source): Envs {
  const env = new EnvReader(source);
  const NODE_ENV = env.oneOf('NODE_ENV', NODE_ENVS, 'development');
  const isProduction = NODE_ENV === 'production';
  // Unit tests never talk to a real database or sign real tokens, so they get placeholders.
  const testOnly = (value: string): string | undefined => (NODE_ENV === 'test' ? value : undefined);

  const envs: Envs = {
    NODE_ENV,
    isProduction,
    isDevelopment: NODE_ENV === 'development',
    isTest: NODE_ENV === 'test',

    HOST: env.string('HOST', '0.0.0.0'),
    PORT: env.int('PORT', 3000, { min: 1, max: 65535 }),
    API_PREFIX: env.string('API_PREFIX', 'api').replace(/^\/+|\/+$/g, ''),
    CORS_ORIGINS: env.list('CORS_ORIGINS', isProduction ? [] : ['*']),
    TRUST_PROXY: parseTrustProxy(env.optionalString('TRUST_PROXY'), env.errors),

    RATE_LIMIT_ENABLED: env.bool('RATE_LIMIT_ENABLED', true),
    RATE_LIMIT_TTL: env.duration('RATE_LIMIT_TTL', 60),
    RATE_LIMIT_MAX: env.int('RATE_LIMIT_MAX', 120, { min: 1 }),
    RATE_LIMIT_AUTH_MAX: env.int('RATE_LIMIT_AUTH_MAX', 10, { min: 1 }),

    LOG_LEVEL: env.oneOf('LOG_LEVEL', LOG_LEVELS, isProduction ? 'log' : 'debug'),
    LOG_FORMAT: env.oneOf('LOG_FORMAT', LOG_FORMATS, isProduction ? 'json' : 'pretty'),
    LOG_COLORS: env.bool('LOG_COLORS', !isProduction),
    LOG_HTTP_REQUESTS: env.bool('LOG_HTTP_REQUESTS', true),

    SWAGGER_ENABLED: env.bool('SWAGGER_ENABLED', !isProduction),
    SWAGGER_PATH: env.string('SWAGGER_PATH', 'docs').replace(/^\/+|\/+$/g, ''),
    SWAGGER_TITLE: env.string('SWAGGER_TITLE', 'Turizm API'),
    SWAGGER_VERSION: env.string('SWAGGER_VERSION', '1.0.0'),

    UPLOAD_DIR: resolve(env.string('UPLOAD_DIR', 'uploads')),
    UPLOAD_MAX_FILE_SIZE_MB: env.int('UPLOAD_MAX_FILE_SIZE_MB', 10, { min: 1, max: 1024 }),
    UPLOAD_MAX_FILES: env.int('UPLOAD_MAX_FILES', 10, { min: 1, max: 100 }),
    UPLOAD_ALLOWED_MIME_TYPES: env.list('UPLOAD_ALLOWED_MIME_TYPES', [
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]),

    MINIO_ENDPOINT: env.string('MINIO_ENDPOINT', 'localhost'),
    MINIO_PORT: env.int('MINIO_PORT', 9000, { min: 1, max: 65535 }),
    MINIO_USE_SSL: env.bool('MINIO_USE_SSL', false),
    // Local MinIO defaults; production must set real credentials.
    MINIO_ACCESS_KEY: env.string('MINIO_ACCESS_KEY', isProduction ? undefined : 'minioadmin'),
    MINIO_SECRET_KEY: env.string('MINIO_SECRET_KEY', isProduction ? undefined : 'minioadmin'),
    MINIO_BUCKET: env.string('MINIO_BUCKET', 'turizm'),
    MINIO_REGION: env.string('MINIO_REGION', 'us-east-1'),
    MINIO_PUBLIC_URL: env.optionalString('MINIO_PUBLIC_URL'),
    STORAGE_URL_EXPIRES_IN: env.duration('STORAGE_URL_EXPIRES_IN', 3 * 3600),
    STORAGE_UPLOAD_EXPIRES_IN: env.duration('STORAGE_UPLOAD_EXPIRES_IN', 3600),
    MEDIA_MAX_FILE_SIZE_MB: env.int('MEDIA_MAX_FILE_SIZE_MB', 2048, { min: 1, max: 51200 }),
    MEDIA_ALLOWED_MIME_TYPES: env.list('MEDIA_ALLOWED_MIME_TYPES', [
      'video/*',
      'image/*',
      'audio/*',
      'application/pdf',
      'application/zip',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain',
    ]),

    UPLOAD_PART_SIZE_MB: env.int('UPLOAD_PART_SIZE_MB', 10, { min: 5, max: 1024 }),
    SUBMISSION_MAX_FILE_SIZE_MB: env.int('SUBMISSION_MAX_FILE_SIZE_MB', 500, { min: 1, max: 51200 }),
    FFMPEG_PATH: env.string('FFMPEG_PATH', 'ffmpeg'),
    FFPROBE_PATH: env.string('FFPROBE_PATH', 'ffprobe'),
    MEDIA_TMP_DIR: resolve(env.string('MEDIA_TMP_DIR', tmpdir())),
    HLS_ENABLED: env.bool('HLS_ENABLED', true),
    HLS_MAX_HEIGHT: env.int('HLS_MAX_HEIGHT', 720, { min: 144, max: 2160 }),
    HLS_SEGMENT_SECONDS: env.int('HLS_SEGMENT_SECONDS', 6, { min: 2, max: 30 }),

    REDIS_HOST: env.string('REDIS_HOST', 'localhost'),
    REDIS_PORT: env.int('REDIS_PORT', 6379, { min: 1, max: 65535 }),
    REDIS_PASSWORD: env.optionalString('REDIS_PASSWORD'),
    REDIS_DB: env.int('REDIS_DB', 0, { min: 0, max: 15 }),
    JOBS_PREFIX: env.string('JOBS_PREFIX', 'turizm'),
    JOBS_WORKER_ENABLED: env.bool('JOBS_WORKER_ENABLED', true),
    JOBS_CONCURRENCY: env.int('JOBS_CONCURRENCY', 5, { min: 1, max: 100 }),
    JOBS_ATTEMPTS: env.int('JOBS_ATTEMPTS', 3, { min: 1, max: 50 }),
    JOBS_BACKOFF_MS: env.int('JOBS_BACKOFF_MS', 5000, { min: 0 }),
    CRON_ENABLED: env.bool('CRON_ENABLED', true),
    CRON_TIMEZONE: env.string('CRON_TIMEZONE', 'Asia/Tashkent'),
    MAINTENANCE_CRON: env.string('MAINTENANCE_CRON', '0 3 * * *'),
    PENDING_UPLOAD_TTL: env.duration('PENDING_UPLOAD_TTL', 24 * 3600),

    DATABASE_URL: env.string('DATABASE_URL', testOnly('postgresql://test:test@localhost:5432/test')),

    JWT_ACCESS_SECRET: env.secret('JWT_ACCESS_SECRET', testOnly('test-access-secret-0123456789abcdef')),
    JWT_REFRESH_SECRET: env.secret('JWT_REFRESH_SECRET', testOnly('test-refresh-secret-0123456789abcdef')),
    JWT_ACCESS_EXPIRES_IN: env.duration('JWT_ACCESS_EXPIRES_IN', 15 * 60),
    JWT_REFRESH_EXPIRES_IN: env.duration('JWT_REFRESH_EXPIRES_IN', 30 * 86400),

    SMS_PROVIDER: env.oneOf('SMS_PROVIDER', SMS_PROVIDERS, 'log'),
    ESKIZ_BASE_URL: env.string('ESKIZ_BASE_URL', 'https://notify.eskiz.uz/api').replace(/\/+$/, ''),
    ESKIZ_EMAIL: env.optionalString('ESKIZ_EMAIL'),
    ESKIZ_PASSWORD: env.optionalString('ESKIZ_PASSWORD'),
    ESKIZ_FROM: env.string('ESKIZ_FROM', '4546'),
    SMS_OTP_TEMPLATE: env.string('SMS_OTP_TEMPLATE', 'Polaris: tasdiqlash kodi {code}'),
    OTP_LENGTH: env.int('OTP_LENGTH', 6, { min: 4, max: 8 }),
    OTP_TTL: env.duration('OTP_TTL', 5 * 60),
    OTP_RESEND_INTERVAL: env.duration('OTP_RESEND_INTERVAL', 60),
    OTP_MAX_ATTEMPTS: env.int('OTP_MAX_ATTEMPTS', 5, { min: 1, max: 20 }),

    PUSH_PROVIDER: env.oneOf('PUSH_PROVIDER', PUSH_PROVIDERS, 'log'),
    FCM_PROJECT_ID: env.optionalString('FCM_PROJECT_ID'),
    FCM_CLIENT_EMAIL: env.optionalString('FCM_CLIENT_EMAIL'),
    FCM_PRIVATE_KEY: env.optionalString('FCM_PRIVATE_KEY')?.replace(/\\n/g, '\n'),

    PAYME_MERCHANT_ID: env.optionalString('PAYME_MERCHANT_ID'),
    PAYME_KEY: env.optionalString('PAYME_KEY'),
    PAYME_ACCOUNT_FIELD: env.string('PAYME_ACCOUNT_FIELD', 'order_id'),
    PAYME_CHECKOUT_URL: env.string('PAYME_CHECKOUT_URL', 'https://checkout.test.paycom.uz').replace(/\/+$/, ''),
    PAYME_RETURN_URL: env.optionalString('PAYME_RETURN_URL'),
    PAYME_IKPU_CODE: env.optionalString('PAYME_IKPU_CODE'),
    PAYME_PACKAGE_CODE: env.optionalString('PAYME_PACKAGE_CODE'),
    PAYME_VAT_PERCENT: env.int('PAYME_VAT_PERCENT', 0, { min: 0, max: 100 }),
    PAYME_UNITS: env.optionalString('PAYME_UNITS') === undefined ? undefined : env.int('PAYME_UNITS', 0, { min: 1 }),
    CLICK_SERVICE_ID: env.optionalString('CLICK_SERVICE_ID'),
    CLICK_MERCHANT_ID: env.optionalString('CLICK_MERCHANT_ID'),
    CLICK_SECRET_KEY: env.optionalString('CLICK_SECRET_KEY'),
    CLICK_MERCHANT_USER_ID: env.optionalString('CLICK_MERCHANT_USER_ID'),
    CLICK_CHECKOUT_URL: env.string('CLICK_CHECKOUT_URL', 'https://my.click.uz/services/pay'),
    CLICK_RETURN_URL: env.optionalString('CLICK_RETURN_URL'),
    INSTALLMENT_GRACE_DAYS: env.int('INSTALLMENT_GRACE_DAYS', 3, { min: 0, max: 60 }),
    INSTALLMENT_LOCK_OVERDUE: env.bool('INSTALLMENT_LOCK_OVERDUE', true),
    INSTALLMENT_REMIND_DAYS: env.int('INSTALLMENT_REMIND_DAYS', 3, { min: 0, max: 30 }),
  };

  if (envs.PUSH_PROVIDER === 'fcm' && (!envs.FCM_PROJECT_ID || !envs.FCM_CLIENT_EMAIL || !envs.FCM_PRIVATE_KEY)) {
    env.errors.push('FCM_PROJECT_ID, FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY are required when PUSH_PROVIDER=fcm');
  }

  if (envs.SMS_PROVIDER === 'eskiz' && (!envs.ESKIZ_EMAIL || !envs.ESKIZ_PASSWORD)) {
    env.errors.push('ESKIZ_EMAIL and ESKIZ_PASSWORD are required when SMS_PROVIDER=eskiz');
  }
  if (!envs.SMS_OTP_TEMPLATE.includes('{code}')) {
    env.errors.push('SMS_OTP_TEMPLATE must contain the {code} placeholder');
  }

  if (envs.PAYME_IKPU_CODE !== undefined && envs.PAYME_PACKAGE_CODE === undefined) {
    env.errors.push('PAYME_PACKAGE_CODE is required when PAYME_IKPU_CODE is set (Payme rejects receipts without it)');
  }
  // `;` separates the checkout link parameters, so it cannot appear in the return URL.
  if (envs.PAYME_RETURN_URL !== undefined && (!/^https?:\/\/[^/]+/.test(envs.PAYME_RETURN_URL) || envs.PAYME_RETURN_URL.includes(';'))) {
    env.errors.push(`PAYME_RETURN_URL must be an absolute http(s) URL without ";", got "${envs.PAYME_RETURN_URL}"`);
  }
  if (envs.CLICK_SERVICE_ID !== undefined && (!envs.CLICK_MERCHANT_ID || !envs.CLICK_SECRET_KEY)) {
    env.errors.push('CLICK_MERCHANT_ID and CLICK_SECRET_KEY are required when CLICK_SERVICE_ID is set');
  }
  if (!/^https?:\/\/\S+$/.test(envs.CLICK_CHECKOUT_URL)) {
    env.errors.push(`CLICK_CHECKOUT_URL must be an absolute http(s) URL, got "${envs.CLICK_CHECKOUT_URL}"`);
  }
  if (envs.CLICK_RETURN_URL !== undefined && !/^https?:\/\/[^/]+/.test(envs.CLICK_RETURN_URL)) {
    env.errors.push(`CLICK_RETURN_URL must be an absolute http(s) URL, got "${envs.CLICK_RETURN_URL}"`);
  }
  if (!/^https?:\/\/[^/]+$/.test(envs.PAYME_CHECKOUT_URL)) {
    env.errors.push(`PAYME_CHECKOUT_URL must be an origin like https://checkout.paycom.uz, got "${envs.PAYME_CHECKOUT_URL}"`);
  }

  if (envs.JWT_ACCESS_SECRET !== '' && envs.JWT_ACCESS_SECRET === envs.JWT_REFRESH_SECRET) {
    env.errors.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
  }

  if (envs.MINIO_PUBLIC_URL !== undefined && !/^https?:\/\/[^/]+\/?$/.test(envs.MINIO_PUBLIC_URL)) {
    env.errors.push(`MINIO_PUBLIC_URL must be an origin like https://cdn.example.com, got "${envs.MINIO_PUBLIC_URL}"`);
  }

  if (env.errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n  - ${env.errors.join('\n  - ')}`);
  }
  return Object.freeze(envs);
}

/**
 * Loads the nearest `.env` (walking up from cwd, so it works both from the repo root
 * and from `apps/api` where `nx serve` runs). `ENV_FILE` overrides the lookup.
 * Variables already set in the real environment always win.
 */
function loadEnvFile(): void {
  const explicit = process.env.ENV_FILE;
  if (explicit) {
    process.loadEnvFile(resolve(explicit));
    return;
  }
  let dir = process.cwd();
  for (;;) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

if (process.env.NODE_ENV !== 'test') {
  loadEnvFile();
}

export const envs: Envs = parseEnvs(process.env);
