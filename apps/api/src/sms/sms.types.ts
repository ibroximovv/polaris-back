/** Injection token of the active SMS transport (chosen by SMS_PROVIDER). */
export const SMS_SENDER = Symbol('SMS_SENDER');

/** A transport that delivers one SMS. Throws when the message could not be sent. */
export interface SmsSender {
  readonly name: string;
  /** `phone` is E.164 (+998901234567). */
  send(phone: string, message: string): Promise<void>;
}

/** Raised by senders; SmsService turns it into a 503 for the client. */
export class SmsDeliveryError extends Error {
  readonly cause?: unknown;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = 'SmsDeliveryError';
    this.cause = options?.cause;
  }
}
