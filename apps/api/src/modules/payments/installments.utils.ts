import type { InstallmentOption } from '@nestjs-template/types';

/** Allowed month counts in a course's `installment_months`. */
export const MIN_INSTALLMENT_MONTHS = 2;
export const MAX_INSTALLMENT_MONTHS = 24;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Splits a price (so'm) into `months` parts of whole so'm. Every month after the first pays the
 * same amount; the first one also takes the rounding remainder, so the parts always add up.
 */
export function splitInstallments(price: number, months: number): number[] {
  if (!Number.isInteger(months) || months < 1) throw new Error(`Invalid month count: ${months}`);
  const totalTiyin = Math.round(price * 100);
  const monthlyTiyin = Math.floor(totalTiyin / months / 100) * 100;
  const firstTiyin = totalTiyin - monthlyTiyin * (months - 1);
  return [firstTiyin, ...Array.from({ length: months - 1 }, () => monthlyTiyin)].map((tiyin) => tiyin / 100);
}

export function installmentOption(price: number, months: number): InstallmentOption {
  const parts = splitInstallments(price, months);
  return { months, first_amount: parts[0], monthly_amount: parts[1] ?? parts[0], total: price };
}

/** Options for the price block: one per configured month count, none for a free course. */
export function installmentOptions(price: number, months: readonly number[]): InstallmentOption[] {
  if (price <= 0) return [];
  return [...months].sort((a, b) => a - b).map((count) => installmentOption(price, count));
}

/**
 * Due date of month `number` (1-based): the first is due right away, the next ones on the same
 * day of the following months. A day the month does not have moves to its last day (31 -> 30/28).
 */
export function installmentDueDate(start: Date, number: number): Date {
  const date = new Date(start);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + number - 1);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date;
}

/** The installment is unpaid past its due date plus the grace days. */
export function isPastGrace(dueDate: Date, graceDays: number, now: Date = new Date()): boolean {
  return now.getTime() > dueDate.getTime() + graceDays * DAY_MS;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}
