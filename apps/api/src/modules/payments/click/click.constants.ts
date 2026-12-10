import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Click Shop API protocol (Prepare / Complete callbacks).
 * Docs: https://docs.click.uz/click-api-request/
 */

export const CLICK_PROVIDER = 'click';

export const ClickAction = { PREPARE: 0, COMPLETE: 1 } as const;

/** Error codes fixed by the protocol; 0 = success. */
export const ClickErrorCode = {
  SUCCESS: 0,
  SIGN_CHECK_FAILED: -1,
  INCORRECT_AMOUNT: -2,
  ACTION_NOT_FOUND: -3,
  ALREADY_PAID: -4,
  ORDER_NOT_FOUND: -5,
  TRANSACTION_NOT_FOUND: -6,
  FAILED_TO_UPDATE: -7,
  BAD_REQUEST: -8,
  TRANSACTION_CANCELLED: -9,
} as const;

export const CLICK_ERROR_NOTES: Record<number, string> = {
  [ClickErrorCode.SUCCESS]: 'Success',
  [ClickErrorCode.SIGN_CHECK_FAILED]: 'SIGN CHECK FAILED!',
  [ClickErrorCode.INCORRECT_AMOUNT]: 'Incorrect parameter amount',
  [ClickErrorCode.ACTION_NOT_FOUND]: 'Action not found',
  [ClickErrorCode.ALREADY_PAID]: 'Already paid',
  [ClickErrorCode.ORDER_NOT_FOUND]: 'User does not exist',
  [ClickErrorCode.TRANSACTION_NOT_FOUND]: 'Transaction does not exist',
  [ClickErrorCode.FAILED_TO_UPDATE]: 'Failed to update user',
  [ClickErrorCode.BAD_REQUEST]: 'Error in request from click',
  [ClickErrorCode.TRANSACTION_CANCELLED]: 'Transaction cancelled',
};

/** Raw form fields Click posts. Every value arrives as a string and nothing is trusted. */
export interface ClickRequest {
  click_trans_id?: string;
  service_id?: string;
  click_paydoc_id?: string;
  merchant_trans_id?: string;
  merchant_prepare_id?: string;
  amount?: string;
  action?: string;
  error?: string;
  error_note?: string;
  sign_time?: string;
  sign_string?: string;
}

export interface ClickResponse {
  click_trans_id: number | null;
  merchant_trans_id: string | null;
  merchant_prepare_id?: number | null;
  merchant_confirm_id?: number | null;
  error: number;
  error_note: string;
}

/**
 * md5(click_trans_id + service_id + secret + merchant_trans_id + [merchant_prepare_id] + amount
 * + action + sign_time), built from the raw strings Click sent.
 */
export function clickSignature(request: ClickRequest, secretKey: string): string {
  const prepareId = request.action === String(ClickAction.COMPLETE) ? (request.merchant_prepare_id ?? '') : '';
  const source =
    `${request.click_trans_id ?? ''}${request.service_id ?? ''}${secretKey}${request.merchant_trans_id ?? ''}` +
    `${prepareId}${request.amount ?? ''}${request.action ?? ''}${request.sign_time ?? ''}`;
  return createHash('md5').update(source, 'utf-8').digest('hex');
}

/** Constant-time check of `sign_string`. */
export function isClickSignValid(request: ClickRequest, secretKey: string): boolean {
  const given = (request.sign_string ?? '').toLowerCase();
  const expected = clickSignature(request, secretKey);
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Whole so'm without decimals, otherwise two decimals: 150000, 150000.50. */
export function formatClickAmount(amountInSom: number): string {
  return Number.isInteger(amountInSom) ? String(amountInSom) : amountInSom.toFixed(2);
}

export interface ClickCheckoutLinkParams {
  checkoutUrl: string;
  serviceId: string;
  merchantId: string;
  merchantUserId?: string;
  orderId: string;
  amountInSom: number;
  /** `order_id=<id>` is appended. */
  returnUrl?: string;
}

/** Checkout link: `https://my.click.uz/services/pay?service_id=..&merchant_id=..&amount=..&transaction_param=<order>`. */
export function buildClickCheckoutUrl(params: ClickCheckoutLinkParams): string {
  const url = new URL(params.checkoutUrl);
  url.searchParams.set('service_id', params.serviceId);
  url.searchParams.set('merchant_id', params.merchantId);
  if (params.merchantUserId) url.searchParams.set('merchant_user_id', params.merchantUserId);
  url.searchParams.set('amount', formatClickAmount(params.amountInSom));
  url.searchParams.set('transaction_param', params.orderId);
  if (params.returnUrl) {
    const back = new URL(params.returnUrl);
    back.searchParams.set('order_id', params.orderId);
    url.searchParams.set('return_url', back.toString());
  }
  return url.toString();
}
