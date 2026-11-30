/** Injection token of the active push transport (chosen by PUSH_PROVIDER). */
export const PUSH_SENDER = Symbol('PUSH_SENDER');

export interface PushMessage {
  title: string;
  body: string;
  /** String values only (FCM requirement). */
  data?: Record<string, string>;
}

export interface PushResult {
  /** Tokens the provider rejected as unknown/expired; the caller removes them. */
  invalidTokens: string[];
}

export interface PushSender {
  readonly name: string;
  send(tokens: string[], message: PushMessage): Promise<PushResult>;
}
