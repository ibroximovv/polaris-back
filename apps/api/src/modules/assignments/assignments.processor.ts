import type { Job } from 'bullmq';
import { BaseProcessor, JobProcessor } from '../../jobs/base.processor';
import { QUEUES } from '../../jobs/queues';
import { AssignmentsService, SUBMISSION_CHECK_JOB, type SubmissionJobData } from './assignments.service';

@JobProcessor(QUEUES.SUBMISSIONS, { concurrency: 2 })
export class AssignmentsProcessor extends BaseProcessor<SubmissionJobData, { status: string }> {
  constructor(private readonly assignments: AssignmentsService) {
    super();
  }

  protected async handle(job: Job<SubmissionJobData, { status: string }>): Promise<{ status: string }> {
    if (job.name === SUBMISSION_CHECK_JOB) return this.assignments.check(job.data.submission_id);
    throw new Error(`Unknown submissions job "${job.name}"`);
  }
}
