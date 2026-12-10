// Payments: an order buys one course, Payme pays it, a paid order opens the course (enrollment).

export type OrderStatus = 'PENDING' | 'PAID' | 'CANCELLED' | 'REFUNDED';

export const ORDER_STATUSES: readonly OrderStatus[] = ['PENDING', 'PAID', 'CANCELLED', 'REFUNDED'];

/** Language of the Payme checkout page. */
export type PaymeLang = 'uz' | 'ru' | 'en';

/** Online payment systems. */
export type PaymentProvider = 'payme' | 'click';

export const PAYMENT_PROVIDERS: readonly PaymentProvider[] = ['payme', 'click'];

export interface Order {
  id: string;
  course: { id: string; title: string };
  /** UZS (so'm). */
  amount: number;
  status: OrderStatus;
  /** Provider that paid the order ("payme", "click", "manual"); null while unpaid. */
  provider: string | null;
  /** Installment plan the order belongs to; null for a full payment. */
  plan_id: string | null;
  /** 1-based month number in the plan; null for a full payment. */
  installment_number: number | null;
  /** When the installment must be paid; null for a full payment. */
  due_date: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

/** Admin list row: the order with its buyer. */
export interface AdminOrder extends Order {
  user: { id: string; full_name: string; phone: string };
}

/** Result of starting a payment: the order to pay now and the payment page to redirect to. */
export interface PaymentCheckout {
  /** The order paid by this link (the first or the next month of a plan). */
  order: Order;
  provider: PaymentProvider;
  checkout_url: string;
  /** The installment plan when paying in parts. */
  plan: InstallmentPlan | null;
}

/** What Payme needs to find and check an order (sandbox tests, Payme moderation). */
export interface PaymeOrderAccount {
  /** The `account` object Payme sends, e.g. `{ "order_id": "<order uuid>" }`. */
  account: Record<string, string>;
  /** Order amount in tiyin (so'm * 100), as Payme sends it. */
  amount: number;
}

/** Admin: an order created for Payme tests, with what to enter in the Payme sandbox. */
export interface AdminOrderCheckout {
  order: AdminOrder;
  checkout_url: string;
  payme: PaymeOrderAccount;
}

/** One way to split the price (price block and checkout, FE-03, FE-07). */
export interface InstallmentOption {
  months: number;
  /** First payment, UZS; it also covers the rounding remainder. */
  first_amount: number;
  /** Every next month, UZS. */
  monthly_amount: number;
  total: number;
}

export type InstallmentPlanStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export const INSTALLMENT_PLAN_STATUSES: readonly InstallmentPlanStatus[] = ['ACTIVE', 'COMPLETED', 'CANCELLED'];

/** Paying a course month by month (BE-07, FE-10). Each month is an order with a due date. */
export interface InstallmentPlan {
  id: string;
  course: { id: string; title: string };
  months: number;
  /** UZS (so'm). */
  total_amount: number;
  paid_amount: number;
  status: InstallmentPlanStatus;
  /** Months in order. */
  installments: Order[];
  /** The earliest unpaid month (the one "Pay next month" pays); null when nothing is left. */
  next_installment: Order | null;
  /** An unpaid month is past its due date. */
  is_overdue: boolean;
  /** Access is closed because of the debt (after the grace days, when the rule is on). */
  access_locked: boolean;
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
}

/** Admin list row: the plan with its buyer. */
export interface AdminInstallmentPlan extends InstallmentPlan {
  user: { id: string; full_name: string; phone: string };
}

/** Why the student may or may not study the course. */
export type CourseAccessReason = 'free' | 'paid' | 'staff' | 'not_paid' | 'overdue';

/** Whether the student may study the course (free, or paid). */
export interface CourseAccess {
  course_id: string;
  /** UZS (so'm); 0 = free. */
  price: number;
  has_access: boolean;
  reason: CourseAccessReason;
  enrolled_at: string | null;
  /** The unpaid full order, to continue the payment. */
  pending_order: Order | null;
  /** The installment plan in progress (active or completed), if the student pays in parts. */
  plan: InstallmentPlan | null;
  /** Ways to split the price; empty when the course is paid only in full. */
  installment_options: InstallmentOption[];
}

/** Admin: one row of the Click transaction journal. */
export type ClickTransactionState = 'PREPARED' | 'COMPLETED' | 'CANCELLED';

export const CLICK_TRANSACTION_STATES: readonly ClickTransactionState[] = ['PREPARED', 'COMPLETED', 'CANCELLED'];

export interface ClickTransactionRecord {
  /** merchant_prepare_id. */
  id: number;
  /** Click's transaction id. */
  click_trans_id: string;
  click_paydoc_id: string;
  order_id: string;
  /** UZS (so'm). */
  amount: number;
  state: ClickTransactionState;
  /** Error code Click sent with Complete. */
  error: number | null;
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
}

export type PaymeTransactionState = 'CREATED' | 'PERFORMED' | 'CANCELLED' | 'CANCELLED_AFTER_PERFORM';

export const PAYME_TRANSACTION_STATES: readonly PaymeTransactionState[] = [
  'CREATED',
  'PERFORMED',
  'CANCELLED',
  'CANCELLED_AFTER_PERFORM',
];

/** Admin: one row of the Payme transaction journal. */
export interface PaymeTransactionRecord {
  id: string;
  /** Payme's transaction id. */
  transaction_id: string;
  order_id: string;
  /** UZS (so'm). */
  amount: number;
  state: PaymeTransactionState;
  create_time: string;
  perform_time: string | null;
  cancel_time: string | null;
  /** Payme cancel reason code. */
  reason: number | null;
}
