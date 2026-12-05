import type { PaymeConfig } from './payme.config';

/**
 * Fiscal receipt (`detail` of CheckPerformTransaction). Payme passes it to the tax office (OFD).
 * Docs: https://developer.help.paycom.uz/metody-merchant-api/checktransaction/
 *
 * Every amount is in tiyin, and Σ (price * count - discount) must equal the transaction amount,
 * otherwise Payme rejects the receipt.
 */
export interface PaymeReceiptItem {
  title: string;
  price: number;
  count: number;
  /** IKPU (MXIK), required. */
  code: string;
  /** VAT percent, required (0 is valid). */
  vat_percent: number;
  /** Package code of the IKPU; Payme/OFD reject the receipt without it. */
  package_code: string;
  /** Unit classifier; omitted when not configured (0 is not a valid code). */
  units?: number;
  discount: number;
}

export interface PaymeReceiptDetail {
  /** 0 = sale. */
  receipt_type: 0;
  items: PaymeReceiptItem[];
}

/** Payme limits the item title; long course titles are cut. */
const MAX_TITLE_LENGTH = 128;

/** One course = one receipt line with the configured IKPU. */
export function buildCourseReceipt(
  courseTitle: string,
  amountInTiyin: number,
  fiscal: NonNullable<PaymeConfig['fiscal']>,
): PaymeReceiptDetail {
  return {
    receipt_type: 0,
    items: [
      {
        title: courseTitle.slice(0, MAX_TITLE_LENGTH),
        price: amountInTiyin,
        count: 1,
        code: fiscal.ikpuCode,
        vat_percent: fiscal.vatPercent,
        package_code: fiscal.packageCode,
        ...(fiscal.units ? { units: fiscal.units } : {}),
        discount: 0,
      },
    ],
  };
}

/** Σ (price * count - discount), tiyin. */
export function receiptTotal(detail: PaymeReceiptDetail): number {
  return detail.items.reduce((sum, item) => sum + item.price * item.count - item.discount, 0);
}
