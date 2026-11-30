import type { Assignment, FeedbackItem, Submission } from '@nestjs-template/types';
import type { Prisma } from '../../generated/prisma/client';

export const submissionInclude = {
  user: { select: { id: true, full_name: true, phone: true } },
  assignment: { select: { max_points: true, module: { select: { course_id: true } } } },
  upload: true,
  feedback: { orderBy: [{ start_seconds: 'asc' }, { created_at: 'asc' }] },
} satisfies Prisma.SubmissionInclude;
export type SubmissionRow = Prisma.SubmissionGetPayload<{ include: typeof submissionInclude }>;
export type AssignmentRecord = Prisma.AssignmentGetPayload<object>;
export type FeedbackRecord = Prisma.FeedbackItemGetPayload<object>;

export function toAssignmentResponse(record: AssignmentRecord): Assignment {
  return {
    id: record.id,
    module_id: record.module_id,
    title: record.title,
    instructions: record.instructions,
    languages: record.languages,
    max_duration_seconds: record.max_duration_seconds,
    max_attempts: record.max_attempts,
    max_points: record.max_points,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

export function toFeedbackResponse(record: FeedbackRecord): FeedbackItem {
  return {
    id: record.id,
    kind: record.kind,
    source: record.source,
    start_seconds: record.start_seconds,
    end_seconds: record.end_seconds,
    original: record.original,
    suggestion: record.suggestion,
    comment: record.comment,
    created_at: record.created_at.toISOString(),
  };
}

export function toSubmissionResponse(row: SubmissionRow, link: { url: string; expires_at: Date } | null): Submission {
  return {
    id: row.id,
    assignment_id: row.assignment_id,
    user: row.user,
    language: row.language,
    status: row.status,
    duration_seconds: row.duration_seconds,
    error: row.error,
    score: row.score,
    max_points: row.assignment.max_points,
    review_comment: row.review_comment,
    reviewed_at: row.reviewed_at?.toISOString() ?? null,
    video_url: link?.url ?? null,
    video_url_expires_at: link?.expires_at.toISOString() ?? null,
    feedback: row.feedback.map(toFeedbackResponse),
    created_at: row.created_at.toISOString(),
  };
}

/** Submissions that count towards the attempt limit: everything except rejected videos. */
export const countsAsAttempt = (status: string): boolean => status !== 'FAILED';
