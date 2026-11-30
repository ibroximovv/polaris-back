// Practical assignments (block 05): the student records a video, staff review it.
// AI analysis (speech-to-text + LLM) will add feedback items with source = AI later.

export interface Assignment {
  id: string;
  module_id: string;
  title: string;
  /** Markdown. */
  instructions: string;
  /** Speech languages the student may choose (ISO 639-1); empty = any. */
  languages: string[];
  max_duration_seconds: number;
  /** null = unlimited. */
  max_attempts: number | null;
  max_points: number;
  created_at: string;
  updated_at: string;
}

/** What the student sees on the assignment page. */
export interface AssignmentForStudent extends Assignment {
  attempts_used: number;
  /** null = unlimited. */
  attempts_left: number | null;
  /** Best reviewed score, null until something is reviewed. */
  best_score: number | null;
}

export type SubmissionStatus = 'UPLOADED' | 'PROCESSING' | 'READY' | 'REVIEWED' | 'FAILED';
export type FeedbackKind = 'GRAMMAR' | 'VOCABULARY' | 'SPEAKING' | 'OTHER';
export type FeedbackSource = 'AI' | 'STAFF';

export interface FeedbackItem {
  id: string;
  kind: FeedbackKind;
  source: FeedbackSource;
  /** Jump the player here, seconds. */
  start_seconds: number | null;
  end_seconds: number | null;
  original: string | null;
  suggestion: string | null;
  comment: string;
  created_at: string;
}

export interface Submission {
  id: string;
  assignment_id: string;
  user: { id: string; full_name: string; phone: string };
  language: string;
  status: SubmissionStatus;
  duration_seconds: number | null;
  /** Why the video was rejected (FAILED). */
  error: string | null;
  score: number | null;
  max_points: number;
  review_comment: string | null;
  reviewed_at: string | null;
  /** Signed link of the video. */
  video_url: string | null;
  video_url_expires_at: string | null;
  feedback: FeedbackItem[];
  created_at: string;
}

/** socket.io (namespace /learning), server -> client. */
export const ASSIGNMENT_WS_EVENTS = {
  /** Submission, whenever its status changes (checked, failed, reviewed). */
  SUBMISSION_UPDATED: 'assignment:submission',
} as const;
