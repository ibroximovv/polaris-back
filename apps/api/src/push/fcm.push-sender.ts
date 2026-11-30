import { Logger } from '@nestjs/common';
import { createSign } from 'node:crypto';
import type { PushMessage, PushResult, PushSender } from './push.types';

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  timeoutMs?: number;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const DEFAULT_TIMEOUT_MS = 10_000;

const base64url = (input: string | Buffer): string => Buffer.from(input).toString('base64url');

/** Signed service-account JWT for the OAuth2 "jwt-bearer" grant (RS256), built with node:crypto. */
export function buildServiceAccountJwt(config: Pick<FcmConfig, 'clientEmail' | 'privateKey'>, nowSeconds: number): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: config.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${base64url(signer.sign(config.privateKey))}`;
}

/**
 * Firebase Cloud Messaging HTTP v1 without the firebase-admin SDK: a service-account JWT is
 * exchanged for an access token (cached until shortly before it expires), then one request per
 * device token. UNREGISTERED / INVALID_ARGUMENT tokens are reported back for removal.
 */
export class FcmPushSender implements PushSender {
  readonly name = 'fcm';
  private readonly logger = new Logger(FcmPushSender.name);
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly config: FcmConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (tokens.length === 0) return { invalidTokens: [] };
    const accessToken = await this.getAccessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${this.config.projectId}/messages:send`;
    const invalidTokens: string[] = [];

    await Promise.all(
      tokens.map(async (token) => {
        const response = await this.fetchFn(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: message.title, body: message.body },
              data: message.data ?? {},
              webpush: { notification: { title: message.title, body: message.body } },
            },
          }),
          signal: AbortSignal.timeout(this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        }).catch((error: unknown) => {
          this.logger.warn(`FCM unreachable: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
        if (!response || response.ok) return;
        const body = await response.text().catch(() => '');
        if (response.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(body)) {
          invalidTokens.push(token);
        } else {
          this.logger.warn(`FCM rejected a push (HTTP ${response.status}): ${body.slice(0, 300)}`);
        }
      }),
    );
    return { invalidTokens };
  }

  private async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.accessToken && this.accessToken.expiresAt - 60_000 > now) return this.accessToken.value;
    const assertion = buildServiceAccountJwt(this.config, Math.floor(now / 1000));
    const response = await this.fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`FCM auth failed (HTTP ${response.status}): ${(await response.text()).slice(0, 300)}`);
    }
    const body = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Error('FCM auth returned no access token');
    this.accessToken = { value: body.access_token, expiresAt: now + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }
}
