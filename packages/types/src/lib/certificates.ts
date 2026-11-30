// Certificates: eligibility is calculated from scores; the certificate itself is collected offline.

export type CertificateStatus = 'NOT_ELIGIBLE' | 'ELIGIBLE' | 'ISSUED';

/** A student's standing for the certificate of one course. */
export interface CertificateProgress {
  course_id: string;
  /** NOT_ELIGIBLE until every module is done and final_score >= min_score. */
  status: CertificateStatus;
  certificate_id: string | null;
  completed_modules: number;
  total_modules: number;
  /** Test points earned, 0-100. */
  test_score: number;
  /** Average assignment score, 0-100; null when the course has no assignments. */
  assignment_score: number | null;
  /** test_score * test_weight + assignment_score * (100 - test_weight); tests only without assignments. */
  final_score: number;
  test_weight: number;
  min_score: number;
  eligible_at: string | null;
  issued_at: string | null;
}

/** Admin list row. */
export interface Certificate {
  id: string;
  course: { id: string; title: string };
  user: { id: string; full_name: string; phone: string };
  status: Exclude<CertificateStatus, 'NOT_ELIGIBLE'>;
  final_score: number;
  test_score: number;
  assignment_score: number | null;
  eligible_at: string;
  issued_at: string | null;
  issued_by: { id: string; full_name: string } | null;
  note: string | null;
}
