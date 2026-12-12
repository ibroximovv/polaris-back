import type { PaymeTransactionState } from '@nestjs-template/types';

/**
 * Payme Merchant API protocol constants.
 * Docs: https://developer.help.paycom.uz/metody-merchant-api/
 */

export const PAYME_METHODS = [
  'CheckPerformTransaction',
  'CreateTransaction',
  'PerformTransaction',
  'CancelTransaction',
  'CheckTransaction',
  'GetStatement',
] as const;

export type PaymeMethod = (typeof PAYME_METHODS)[number];

/** Error codes fixed by the protocol. -31050..-31099 are reserved for merchant (account) errors. */
export const PaymeErrorCode = {
  /** The request could not be parsed / internal error. */
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  /** Wrong or missing authorization. */
  INSUFFICIENT_PRIVILEGES: -32504,

  INVALID_AMOUNT: -31001,
  TRANSACTION_NOT_FOUND: -31003,
  CANNOT_CANCEL: -31007,
  /** Wrong state or the transaction timed out. */
  CANNOT_PERFORM: -31008,

  /** Order not found or not payable. */
  ORDER_NOT_FOUND: -31050,
  /** Another transaction is already paying the order. */
  ORDER_IN_PROGRESS: -31051,
  /** The order (or the course) is already paid. */
  ORDER_ALREADY_PAID: -31052,
} as const;

/** Protocol `state` numbers. */
export const PAYME_STATE_CODES: Record<PaymeTransactionState, number> = {
  CREATED: 1,
  PERFORMED: 2,
  CANCELLED: -1,
  CANCELLED_AFTER_PERFORM: -2,
};

/** A created transaction must be performed within 12 hours. */
export const PAYME_TRANSACTION_TIMEOUT_MS = 12 * 60 * 60 * 1000;

/** Protocol reason 4: "transaction timed out" (used when we cancel an expired one ourselves). */
export const PAYME_TIMEOUT_CANCEL_REASON = 4;

/** Login Payme uses in the Basic authorization header. */
export const PAYME_LOGIN = 'Paycom';

export const PAYME_PROVIDER = 'payme';

/** UZS (so'm) -> tiyin. Payme sends and expects every amount in tiyin. */
export function toTiyin(amountInSom: number): number {
  return Math.round(amountInSom * 100);
}

/** Tiyin -> UZS (so'm). */
export function toSom(amountInTiyin: number): number {
  return Math.round(amountInTiyin) / 100;
}

/** A created transaction older than 12 hours can no longer be performed. */
export function isPaymeTransactionExpired(createTime: bigint | number, now: number = Date.now()): boolean {
  return now - Number(createTime) > PAYME_TRANSACTION_TIMEOUT_MS;
}

export interface PaymeCheckoutLinkParams {
  merchantId: string;
  /** `account` field name configured for the cash register (usually `order_id`). */
  accountField: string;
  orderId: string;
  /** UZS (so'm); converted to tiyin here. */
  amountInSom: number;
  lang: string;
  /** https://checkout.test.paycom.uz or https://checkout.paycom.uz */
  checkoutUrl: string;
  /** Return page after payment (`c=`); `order_id=<id>` is appended. Omitted when empty. */
  returnUrl?: string;
}

/**
 * Checkout link, GET method: `<checkout>/<base64("m=..;ac.<field>=..;a=<tiyin>;l=..;c=..")>`.
 * Docs: https://developer.help.paycom.uz/initsializatsiya-platezhey/otpravka-cheka-po-metodu-get
 */
export function buildPaymeCheckoutUrl(params: PaymeCheckoutLinkParams): string {
  const parts = [
    `m=${params.merchantId}`,
    `ac.${params.accountField}=${params.orderId}`,
    `a=${toTiyin(params.amountInSom)}`,
    `l=${params.lang}`,
  ];
  if (params.returnUrl) parts.push(`c=${withOrderId(params.returnUrl, params.orderId)}`);
  const encoded = Buffer.from(parts.join(';'), 'utf-8').toString('base64');
  return `${params.checkoutUrl.replace(/\/+$/, '')}/${encoded}`;
}

/** Appends `order_id` to the return URL so the result page knows which order to check. */
function withOrderId(returnUrl: string, orderId: string): string {
  const separator = returnUrl.includes('?') ? '&' : '?';
  return `${returnUrl}${separator}order_id=${encodeURIComponent(orderId)}`;
}
