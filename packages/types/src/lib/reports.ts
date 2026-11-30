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
  /** Registrations per day, last 30 days (oldest first). */
  registrations_30d: DailyCount[];
}
