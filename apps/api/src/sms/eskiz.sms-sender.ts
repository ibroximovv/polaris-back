import { Logger } from '@nestjs/common';
import { type SmsSender, SmsDeliveryError } from './sms.types';

export interface EskizConfig {
  baseUrl: string;
  email: string;
  password: string;
  from: string;
  /** Request timeout, ms. */
  timeoutMs?: number;
}

interface EskizTokenResponse {
  data?: { token?: string };
}

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * notify.eskiz.uz transport.
 *
 * - `POST /auth/login` (email, password) returns a bearer token valid for ~30 days; it is cached in memory.
 * - `POST /message/sms/send` (mobile_phone without "+", message, from) sends one SMS.
 * - A 401 means the token expired: log in again once and retry.
 *
 * The message text must match a template approved in the Eskiz cabinet, otherwise Eskiz rejects it.
 */
export class EskizSmsSender implements SmsSender {
  readonly name = 'eskiz';
  private readonly logger = new Logger(EskizSmsSender.name);
  private token: string | null = null;
  private tokenRequest: Promise<string> | null = null;

  constructor(
    private readonly config: EskizConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(phone: string, message: string): Promise<void> {
    let response = await this.postSms(await this.getToken(), phone, message);
    if (response.status === 401) {
      this.token = null;
      response = await this.postSms(await this.getToken(), phone, message);
    }
    if (!response.ok) {
      const body = await safeText(response);
      throw new SmsDeliveryError(`Eskiz rejected the SMS (HTTP ${response.status}): ${body}`);
    }
    this.logger.debug(`SMS sent to ${maskPhone(phone)}`);
  }

  /** One login at a time; concurrent sends share the same request. */
  private getToken(): Promise<string> {
    if (this.token) return Promise.resolve(this.token);
    this.tokenRequest ??= this.login().finally(() => {
      this.tokenRequest = null;
    });
    return this.tokenRequest;
  }

  private async login(): Promise<string> {
    const form = new FormData();
    form.append('email', this.config.email);
    form.append('password', this.config.password);
    const response = await this.request('/auth/login', { method: 'POST', body: form });
    if (!response.ok) {
      throw new SmsDeliveryError(`Eskiz login failed (HTTP ${response.status}): ${await safeText(response)}`);
    }
    const body = (await response.json()) as EskizTokenResponse;
    const token = body.data?.token;
    if (!token) throw new SmsDeliveryError('Eskiz login returned no token');
    this.token = token;
    return token;
  }

  private postSms(token: string, phone: string, message: string): Promise<Response> {
    const form = new FormData();
    form.append('mobile_phone', phone.replace(/^\+/, ''));
    form.append('message', message);
    form.append('from', this.config.from);
    return this.request('/message/sms/send', {
      method: 'POST',
      body: form,
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchFn(`${this.config.baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    } catch (error) {
      throw new SmsDeliveryError(`Eskiz is unreachable: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 300);
  } catch {
    return '';
  }
}

/** +998901234567 -> +99890*****67 (codes and full numbers never go to the log). */
export function maskPhone(phone: string): string {
  return phone.length <= 7 ? phone : `${phone.slice(0, 6)}${'*'.repeat(phone.length - 8)}${phone.slice(-2)}`;
}
