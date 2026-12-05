// Payments: an order buys one course, Payme pays it, a paid order opens the course (enrollment).

export type OrderStatus = 'PENDING' | 'PAID' | 'CANCELLED' | 'REFUNDED';

export const ORDER_STATUSES: readonly OrderStatus[] = ['PENDING', 'PAID', 'CANCELLED', 'REFUNDED'];

/** Language of the Payme checkout page. */
export type PaymeLang = 'uz' | 'ru' | 'en';

export interface Order {
  id: string;
  course: { id: string; title: string };
  /** UZS (so'm). */
  amount: number;
  status: OrderStatus;
  /** Provider that paid the order, e.g. "payme"; null while unpaid. */
  provider: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

/** Admin list row: the order with its buyer. */
export interface AdminOrder extends Order {
  user: { id: string; full_name: string; phone: string };
}

/** Result of starting a payment: the order and the Payme checkout page to redirect to. */
export interface PaymentCheckout {
  order: Order;
  checkout_url: string;
}

/** Whether the student may study the course (free, or paid). */
export interface CourseAccess {
  course_id: string;
  /** UZS (so'm); 0 = free. */
  price: number;
  has_access: boolean;
  enrolled_at: string | null;
  /** The unpaid order, to continue the payment. */
  pending_order: Order | null;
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
