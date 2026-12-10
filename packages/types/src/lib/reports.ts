// Admin dashboard (BE-38). Payment figures are added with the payment block.

export interface DailyCount {
  /** YYYY-MM-DD in the server time zone (CRON_TIMEZONE). */
  date: string;
  count: number;
}

export interface DashboardStats {
  students: {
    total: number;
    active_7d: number;
    new_7d: number;
    new_30d: number;
    blocked: number;
    phone_verified: number;
  };
  learning: {
    courses: number;
    published_courses: number;
    lessons_completed_7d: number;
    test_attempts_7d: number;
    /** Average percent of test attempts in the last 30 days; null without attempts. */
    average_test_percent_30d: number | null;
  };
  assignments: {
    /** Waiting for staff review. */
    pending_review: number;
    processing: number;
    reviewed_7d: number;
  };
  certificates: {
    eligible: number;
    issued: number;
  };
  /** Sales and debts (UZS, so'm). */
  payments: {
    /** Sum of paid orders (full payments and installments). */
    revenue_total: number;
    revenue_30d: number;
    paid_orders_30d: number;
    /** Unpaid full orders and unpaid installments already due. */
    pending_orders: number;
    active_installment_plans: number;
    /** Unpaid installments past their due date. */
    overdue_installments: number;
    overdue_amount: number;
    /** Students with at least one overdue installment. */
    debtors: number;
  };
  /** Registrations per day, last 30 days (oldest first). */
  registrations_30d: DailyCount[];
}
