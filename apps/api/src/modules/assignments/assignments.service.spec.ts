import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { QUEUES } from '../../jobs/queues';
import { FfmpegService } from '../../media/ffmpeg.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeService } from '../../realtime/realtime.service';
import { StorageService } from '../../storage/storage.service';
import { CertificatesService } from '../certificates/certificates.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProgressService } from '../progress/progress.service';
import { UploadsService } from '../uploads/uploads.service';
import { makeUpload } from '../uploads/uploads.test-helpers';
import { AssignmentsService } from './assignments.service';

const date = new Date('2026-01-01T00:00:00.000Z');
const student = { id: 'u1', role: 'USER' as const };
const admin = { id: 'a1', role: 'ADMIN' as const };
const assignment = {
  id: 'as1',
  module_id: 'm1',
  title: 'Tour',
  instructions: 'Record a tour',
  languages: ['en', 'it'],
  max_duration_seconds: 300,
  max_attempts: 2,
  max_points: 100,
  created_at: date,
  updated_at: date,
};
const submissionRow = (overrides: object = {}) => ({
  id: 's1',
  assignment_id: 'as1',
  user_id: 'u1',
  upload_id: 'up1',
  language: 'en',
  status: 'READY' as const,
  duration_seconds: 120,
  error: null,
  score: null,
  review_comment: null,
  reviewed_by: null,
  reviewed_at: null,
  created_at: date,
  updated_at: date,
  user: { id: 'u1', full_name: 'Aziz', phone: '+998901234567' },
  assignment: { max_points: 100, max_duration_seconds: 300, module: { course_id: 'c1' } },
  upload: makeUpload({ uploaded_by: 'u1' }),
  feedback: [],
  ...overrides,
});

describe('AssignmentsService', () => {
  const queue = { add: jest.fn() };
  const prisma = {
    courseModule: { findUnique: jest.fn() },
    assignment: { findUnique: jest.fn(), upsert: jest.fn(), delete: jest.fn() },
    submission: { findMany: jest.fn(), findUnique: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn() },
    feedbackItem: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
    lessonProgress: { count: jest.fn() },
  };
  const uploads = { getAttachable: jest.fn(), assertOwner: jest.fn(), signedUrl: jest.fn(), deleteUploads: jest.fn() };
  const storage = { downloadToFile: jest.fn() };
  const ffmpeg = { createWorkDir: jest.fn(), cleanup: jest.fn(), probe: jest.fn() };
  const progress = { assertCourseAccess: jest.fn(), assertCanStudy: jest.fn() };
  const certificates = { refresh: jest.fn() };
  const notifications = { notify: jest.fn() };
  const realtime = { toUser: jest.fn() };
  let service: AssignmentsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    uploads.signedUrl.mockResolvedValue({ url: 'http://signed', expires_at: date });
    prisma.courseModule.findUnique.mockResolvedValue({ id: 'm1', course_id: 'c1', lessons: [{ id: 'l1' }, { id: 'l2' }] });
    prisma.lessonProgress.count.mockResolvedValue(2);
    prisma.assignment.findUnique.mockResolvedValue(assignment);
    ffmpeg.createWorkDir.mockResolvedValue('/tmp/w');
    const moduleRef = await Test.createTestingModule({
      providers: [
        AssignmentsService,
        { provide: getQueueToken(QUEUES.SUBMISSIONS), useValue: queue },
        { provide: PrismaService, useValue: prisma },
        { provide: UploadsService, useValue: uploads },
        { provide: StorageService, useValue: storage },
        { provide: FfmpegService, useValue: ffmpeg },
        { provide: ProgressService, useValue: progress },
        { provide: CertificatesService, useValue: certificates },
        { provide: NotificationsService, useValue: notifications },
        { provide: RealtimeService, useValue: realtime },
      ],
    }).compile();
    service = moduleRef.get(AssignmentsService);
  });

  describe('upsert / remove', () => {
    it('creates or updates the module assignment', async () => {
      prisma.assignment.upsert.mockResolvedValue(assignment);
      await expect(service.upsert('m1', { title: 'Tour', instructions: 'x', languages: ['en'] })).resolves.toMatchObject({
        id: 'as1',
      });
      expect(prisma.assignment.upsert.mock.calls[0][0].create).toMatchObject({ module_id: 'm1', languages: ['en'] });
    });

    it('404s for an unknown module', async () => {
      prisma.courseModule.findUnique.mockResolvedValue(null);
      await expect(service.upsert('x', { title: 'T', instructions: 'x' })).rejects.toThrow(NotFoundException);
    });

    it('removes submissions videos with the assignment', async () => {
      prisma.submission.findMany.mockResolvedValue([{ upload_id: 'up1' }]);
      await service.remove('as1');
      expect(prisma.assignment.delete).toHaveBeenCalledWith({ where: { id: 'as1' } });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['up1']);
    });
  });

  describe('findForModule', () => {
    it('shows attempts and the best score', async () => {
      prisma.submission.findMany.mockResolvedValue([
        { status: 'REVIEWED', score: 70 },
        { status: 'FAILED', score: null },
      ]);
      await expect(service.findForModule(student, 'm1')).resolves.toMatchObject({
        attempts_used: 1,
        attempts_left: 1,
        best_score: 70,
      });
    });

    it('stays closed for an unpaid course', async () => {
      progress.assertCanStudy.mockRejectedValue(new ForbiddenException('Course #c1 is not paid'));
      await expect(service.findForModule(student, 'm1')).rejects.toThrow('is not paid');
    });

    it('stays closed until every lesson is completed', async () => {
      prisma.lessonProgress.count.mockResolvedValue(1);
      await expect(service.findForModule(student, 'm1')).rejects.toThrow(ForbiddenException);
    });

    it('404s when the module has no assignment', async () => {
      prisma.assignment.findUnique.mockResolvedValue(null);
      await expect(service.findForModule(student, 'm1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('submit', () => {
    beforeEach(() => {
      prisma.submission.count.mockResolvedValue(0);
      uploads.getAttachable.mockResolvedValue(makeUpload({ uploaded_by: 'u1' }));
      prisma.submission.create.mockResolvedValue(submissionRow({ status: 'UPLOADED' }));
    });

    it('creates the submission and queues the check', async () => {
      const result = await service.submit(student, 'as1', { upload_id: 'up1', language: 'en' });
      expect(result).toMatchObject({ status: 'UPLOADED', video_url: 'http://signed' });
      expect(uploads.getAttachable).toHaveBeenCalledWith('up1', 'submission');
      expect(uploads.assertOwner).toHaveBeenCalled();
      expect(queue.add).toHaveBeenCalledWith('check', { submission_id: 's1' }, undefined);
    });

    it('rejects a language outside the list and used-up attempts', async () => {
      await expect(service.submit(student, 'as1', { upload_id: 'up1', language: 'fr' })).rejects.toThrow(BadRequestException);
      prisma.submission.count.mockResolvedValue(2);
      await expect(service.submit(student, 'as1', { upload_id: 'up1', language: 'en' })).rejects.toThrow(ForbiddenException);
    });

    it('maps an already attached upload to 409', async () => {
      prisma.submission.create.mockRejectedValue({ code: 'P2002' });
      await expect(service.submit(student, 'as1', { upload_id: 'up1', language: 'en' })).rejects.toThrow(ConflictException);
    });

    it('keeps the submission when the queue is down', async () => {
      queue.add.mockRejectedValue(new Error('ECONNREFUSED'));
      await expect(service.submit(student, 'as1', { upload_id: 'up1', language: 'en' })).resolves.toMatchObject({ id: 's1' });
    });
  });

  describe('reading submissions', () => {
    it('lists mine and hides others from students', async () => {
      prisma.submission.findMany.mockResolvedValue([submissionRow()]);
      await expect(service.mySubmissions(student, 'as1')).resolves.toHaveLength(1);
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ user_id: 'other' }));
      await expect(service.getSubmission(student, 's1')).rejects.toThrow(NotFoundException);
      await expect(service.getSubmission(admin, 's1')).resolves.toMatchObject({ id: 's1' });
    });

    it('admin list filters', async () => {
      prisma.submission.findMany.mockResolvedValue([submissionRow()]);
      prisma.submission.count = jest.fn().mockResolvedValue(1);
      const result = await service.listSubmissions({ page: 1, limit: 20, sort_order: 'desc', status: 'READY', course_id: 'c1' });
      expect(result.meta.total).toBe(1);
      expect(prisma.submission.findMany.mock.calls[0][0].where).toEqual({
        status: 'READY',
        assignment: { module: { course_id: 'c1' } },
      });
    });
  });

  describe('review', () => {
    it('scores, notifies and refreshes the certificate', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow());
      prisma.submission.update.mockResolvedValue(submissionRow({ status: 'REVIEWED', score: 80 }));
      await expect(service.review(admin, 's1', { score: 80, comment: 'Good' })).resolves.toMatchObject({ score: 80 });
      expect(notifications.notify).toHaveBeenCalledWith(['u1'], expect.objectContaining({ type: 'SUBMISSION_REVIEWED' }));
      expect(certificates.refresh).toHaveBeenCalledWith('u1', 'c1');
      expect(realtime.toUser).toHaveBeenCalledWith('u1', 'assignment:submission', expect.any(Object));
    });

    it('rejects scores above the maximum and unchecked videos', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow());
      await expect(service.review(admin, 's1', { score: 101 })).rejects.toThrow(BadRequestException);
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: 'PROCESSING' }));
      await expect(service.review(admin, 's1', { score: 50 })).rejects.toThrow(BadRequestException);
    });
  });

  describe('feedback', () => {
    it('adds, edits and removes staff remarks', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow());
      const item = { id: 'f1', kind: 'GRAMMAR', source: 'STAFF', start_seconds: 12, end_seconds: null, original: 'he go', suggestion: 'he goes', comment: 'Verb', created_at: date };
      prisma.feedbackItem.create.mockResolvedValue(item);
      await expect(
        service.addFeedback(admin, 's1', { kind: 'GRAMMAR', start_seconds: 12, original: 'he go', suggestion: 'he goes', comment: 'Verb' }),
      ).resolves.toMatchObject({ id: 'f1', source: 'STAFF' });
      expect(prisma.feedbackItem.create.mock.calls[0][0].data).toMatchObject({ source: 'STAFF', author_id: 'a1' });

      prisma.feedbackItem.findUnique.mockResolvedValue(item);
      prisma.feedbackItem.update.mockResolvedValue({ ...item, comment: 'Edited' });
      await expect(service.updateFeedback('f1', { comment: 'Edited' })).resolves.toMatchObject({ comment: 'Edited' });
      await service.removeFeedback('f1');
      expect(prisma.feedbackItem.delete).toHaveBeenCalledWith({ where: { id: 'f1' } });
    });

    it('404s for a missing remark', async () => {
      prisma.feedbackItem.findUnique.mockResolvedValue(null);
      await expect(service.removeFeedback('x')).rejects.toThrow(NotFoundException);
    });
  });

  describe('check (worker)', () => {
    beforeEach(() => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: 'UPLOADED' }));
      prisma.submission.update.mockImplementation(async ({ data }) => submissionRow(data));
    });

    it('accepts a video within the limit', async () => {
      ffmpeg.probe.mockResolvedValue({ has_video: true, duration: 200 });
      await expect(service.check('s1')).resolves.toEqual({ status: 'ready' });
      expect(prisma.submission.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { status: 'READY', duration_seconds: 200, error: null } }),
      );
      expect(notifications.notify).not.toHaveBeenCalled();
      expect(ffmpeg.cleanup).toHaveBeenCalledWith('/tmp/w');
    });

    it('fails a too long video and tells the student', async () => {
      ffmpeg.probe.mockResolvedValue({ has_video: true, duration: 400 });
      await expect(service.check('s1')).resolves.toEqual({ status: 'failed' });
      expect(prisma.submission.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED', duration_seconds: 400 }) }),
      );
      expect(notifications.notify).toHaveBeenCalledWith(['u1'], expect.objectContaining({ type: 'SUBMISSION_FAILED' }));
    });

    it('fails an unreadable file', async () => {
      ffmpeg.probe.mockRejectedValue(new Error('invalid data'));
      await expect(service.check('s1')).resolves.toEqual({ status: 'failed' });
    });

    it('skips deleted or finished submissions', async () => {
      prisma.submission.findUnique.mockResolvedValue(null);
      await expect(service.check('s1')).resolves.toEqual({ status: 'skipped (deleted)' });
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: 'REVIEWED' }));
      await expect(service.check('s1')).resolves.toEqual({ status: 'skipped (REVIEWED)' });
    });
  });
});
