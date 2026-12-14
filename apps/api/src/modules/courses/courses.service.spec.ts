import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { UploadsService } from '../uploads/uploads.service';
import { type CourseRecord, CoursesService, toCourseResponse } from './courses.service';

const date = new Date('2026-01-01T00:00:00.000Z');
const record: CourseRecord = {
  id: 'c1',
  slug: 'guide-course',
  title: 'Guide course',
  subtitle: null,
  description: null,
  cover_url: null,
  cover_upload_id: null,
  price: new Prisma.Decimal('1500000.50'),
  learning_outcomes: ['Lead a city tour'],
  test_weight: 70,
  certificate_min_score: 60,
  installment_months: [6, 3],
  is_published: true,
  created_at: date,
  updated_at: date,
};
const student: AuthUser = { id: 'u1', role: 'USER' };
const admin: AuthUser = { id: 'a1', role: 'ADMIN' };
const query = { page: 1, limit: 20, sort_order: 'desc' as const };

describe('CoursesService', () => {
  const uploads = { toMediaFile: jest.fn(), getAttachable: jest.fn(), deleteUploads: jest.fn() };
  const prisma = {
    course: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
  let service: CoursesService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        CoursesService,
        { provide: PrismaService, useValue: prisma },
        { provide: UploadsService, useValue: uploads },
      ],
    }).compile();
    service = moduleRef.get(CoursesService);
  });

  it('toCourseResponse serializes dates and the price', () => {
    expect(toCourseResponse(record)).toMatchObject({
      id: 'c1',
      price: 1500000.5,
      installment_months: [3, 6],
      created_at: date.toISOString(),
    });
  });

  describe('findAllFor', () => {
    it('shows students only published courses', async () => {
      prisma.course.findMany.mockResolvedValue([record]);
      prisma.course.count.mockResolvedValue(1);
      const result = await service.findAllFor(student, {
        ...query,
        search: 'guide',
      });
      expect(result.data).toHaveLength(1);
      expect(prisma.course.findMany.mock.calls[0][0].where).toEqual({
        is_published: true,
        title: { contains: 'guide', mode: 'insensitive' },
      });
    });

    it('shows admins every course', async () => {
      prisma.course.findMany.mockResolvedValue([record]);
      prisma.course.count.mockResolvedValue(1);
      await service.findAllFor(admin, query);
      expect(prisma.course.findMany.mock.calls[0][0].where).toEqual({});
    });

    it('rejects an unsupported sort field', async () => {
      await expect(service.findAllFor(student, { ...query, sort_by: 'secret' })).rejects.toThrow(BadRequestException);
    });
  });

  describe('findDetail', () => {
    const detail = {
      ...record,
      modules: [
        {
          id: 'm1',
          course_id: 'c1',
          title: 'Module',
          description: null,
          image_upload_id: 'img1',
          image: { id: 'img1' },
          files: [{ upload: { id: 'f1' } }],
          position: 0,
          created_at: date,
          updated_at: date,
          lessons: [
            {
              id: 'l1',
              title: 'Lesson',
              position: 0,
              video: { duration: 60 },
              test: { id: 't1', total_points: 100 },
            },
          ],
          test: {
            id: 'mt1',
            lesson_id: null,
            module_id: 'm1',
            title: 'Final',
            total_points: 50,
            pass_score: 70,
            max_attempts: null,
            created_at: date,
            updated_at: date,
            _count: { questions: 10 },
          },
        },
      ],
    };

    it('returns the course outline', async () => {
      prisma.course.findUnique.mockResolvedValue(detail);
      uploads.toMediaFile.mockImplementation((upload: { id: string }) => Promise.resolve({ upload_id: upload.id }));
      const result = await service.findDetail(student, 'c1');
      expect(result.modules[0]).toMatchObject({ image: { upload_id: 'img1' }, files: [{ upload_id: 'f1' }] });
      expect(result.modules[0].lessons).toEqual([
        {
          id: 'l1',
          title: 'Lesson',
          position: 0,
          has_video: true,
          video_duration: 60,
          has_test: true,
        },
      ]);
      expect(result.modules[0].test).toEqual({
        id: 'mt1',
        kind: 'MODULE',
        title: 'Final',
        total_points: 50,
        pass_score: 70,
        max_attempts: null,
        question_count: 10,
      });
    });

    it('hides unpublished courses from students', async () => {
      prisma.course.findUnique.mockResolvedValue({
        ...detail,
        is_published: false,
      });
      await expect(service.findDetail(student, 'c1')).rejects.toThrow(new NotFoundException('Course #c1 not found'));
      await expect(service.findDetail(admin, 'c1')).resolves.toMatchObject({
        id: 'c1',
      });
    });
  });

  describe('findPublished', () => {
    it('lists only published courses', async () => {
      prisma.course.findMany.mockResolvedValue([record]);
      prisma.course.count.mockResolvedValue(1);
      const result = await service.findPublished(query);
      expect(result.data[0]).toMatchObject({
        slug: 'guide-course',
        learning_outcomes: ['Lead a city tour'],
      });
      expect(prisma.course.findMany.mock.calls[0][0].where).toEqual({
        is_published: true,
      });
    });
  });

  describe('cover image', () => {
    const coverUpload = { id: 'cv1' };
    const coverFile = { upload_id: 'cv1', url: 'http://signed/cover.jpg' };

    beforeEach(() => {
      uploads.toMediaFile.mockResolvedValue(coverFile);
      uploads.getAttachable.mockResolvedValue(coverUpload);
    });

    it('shows the uploaded cover in lists, signed, as cover and cover_url', async () => {
      prisma.course.findMany.mockResolvedValue([{ ...record, cover_url: 'http://old', cover: coverUpload }]);
      prisma.course.count.mockResolvedValue(1);
      const result = await service.findPublished(query);
      expect(result.data[0]).toMatchObject({ cover: coverFile, cover_url: 'http://signed/cover.jpg' });
      expect(prisma.course.findMany.mock.calls[0][0].include).toEqual({ cover: true });
    });

    it('keeps the external link when there is no uploaded cover', async () => {
      prisma.course.findMany.mockResolvedValue([{ ...record, cover_url: 'http://cdn/c.jpg', cover: null }]);
      prisma.course.count.mockResolvedValue(1);
      const result = await service.findPublished(query);
      expect(result.data[0]).toMatchObject({ cover: null, cover_url: 'http://cdn/c.jpg' });
    });

    it('creates a course with an uploaded cover image', async () => {
      prisma.course.create.mockResolvedValue({ ...record, cover_upload_id: 'cv1', cover: coverUpload });
      const result = await service.create({ title: 'Guide course', cover_upload_id: 'cv1' });
      expect(uploads.getAttachable).toHaveBeenCalledWith('cv1', 'image');
      expect(prisma.course.create).toHaveBeenCalledWith({
        data: { title: 'Guide course', cover_upload_id: 'cv1', cover_url: null },
        include: { cover: true },
      });
      expect(result.cover).toEqual(coverFile);
    });

    it('rejects a cover upload and a cover link in one request', async () => {
      await expect(service.create({ title: 'T', cover_upload_id: 'cv1', cover_url: 'http://cdn/c.jpg' })).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.course.create).not.toHaveBeenCalled();
    });

    it('replaces the uploaded cover and deletes the old upload', async () => {
      prisma.course.findUnique.mockResolvedValue({ ...record, cover_upload_id: 'old', cover: { id: 'old' } });
      prisma.course.update.mockResolvedValue({ ...record, cover_upload_id: 'cv1', cover: coverUpload });
      await service.update('c1', { cover_upload_id: 'cv1' });
      expect(uploads.getAttachable).toHaveBeenCalledWith('cv1', 'image');
      expect(prisma.course.update).toHaveBeenCalledWith({
        where: { id: 'c1' },
        data: { cover_upload_id: 'cv1', cover_url: null },
        include: { cover: true },
      });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['old']);
    });

    it('removes the uploaded cover with null', async () => {
      prisma.course.findUnique.mockResolvedValue({ ...record, cover_upload_id: 'old', cover: { id: 'old' } });
      prisma.course.update.mockResolvedValue({ ...record, cover: null });
      const result = await service.update('c1', { cover_upload_id: null });
      expect(prisma.course.update.mock.calls[0][0].data).toEqual({ cover_upload_id: null });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['old']);
      expect(result.cover).toBeNull();
    });

    it('drops the uploaded cover when a link is sent instead', async () => {
      prisma.course.findUnique.mockResolvedValue({ ...record, cover_upload_id: 'old', cover: { id: 'old' } });
      prisma.course.update.mockResolvedValue({ ...record, cover_url: 'http://cdn/c.jpg', cover: null });
      await service.update('c1', { cover_url: 'http://cdn/c.jpg' });
      expect(prisma.course.update.mock.calls[0][0].data).toEqual({ cover_url: 'http://cdn/c.jpg', cover_upload_id: null });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['old']);
    });

    it('keeps the cover on an unrelated update', async () => {
      prisma.course.findUnique.mockResolvedValue({ ...record, cover_upload_id: 'cv1', cover: coverUpload });
      prisma.course.update.mockResolvedValue({ ...record, cover_upload_id: 'cv1', cover: coverUpload });
      await service.update('c1', { title: 'New', cover_upload_id: 'cv1' });
      expect(uploads.getAttachable).not.toHaveBeenCalled();
      expect(prisma.course.update.mock.calls[0][0].data).toEqual({ title: 'New' });
      expect(uploads.deleteUploads).toHaveBeenCalledWith([]);
    });

    it('throws NotFoundException when updating an unknown course', async () => {
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.update('nope', { title: 'X' })).rejects.toThrow(new NotFoundException('Course #nope not found'));
    });

    it('deletes the uploaded cover with the course', async () => {
      prisma.course.findUnique.mockResolvedValue({ ...record, cover_upload_id: 'cv1', cover: coverUpload });
      await service.remove('c1');
      expect(prisma.course.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['cv1']);
    });
  });

  describe('findPublicDetail', () => {
    const uuid = '0b6f3c1e-8a3a-4c55-9d2e-1f2a3b4c5d6e';
    const row = {
      ...record,
      modules: [
        {
          id: 'm1',
          course_id: 'c1',
          title: 'Module 1',
          description: null,
          image: { id: 'img1' },
          position: 0,
          created_at: date,
          updated_at: date,
          lessons: [
            {
              id: 'l1',
              title: 'Intro',
              position: 0,
              video: { duration: 120 },
              test: null,
            },
            {
              id: 'l2',
              title: 'Tour',
              position: 1,
              video: null,
              test: { id: 't1', total_points: 100 },
            },
          ],
          test: { id: 'mt1' },
        },
        {
          id: 'm2',
          course_id: 'c1',
          title: 'Module 2',
          description: 'More',
          image: null,
          position: 1,
          created_at: date,
          updated_at: date,
          lessons: [
            {
              id: 'l3',
              title: 'Museum',
              position: 0,
              video: { duration: 300 },
              test: null,
            },
          ],
          test: null,
        },
      ],
    };

    it('returns the public outline with counts', async () => {
      prisma.course.findFirst.mockResolvedValue(row);
      uploads.toMediaFile.mockResolvedValue({ upload_id: 'img1' });
      const result = await service.findPublicDetail('Guide-Course');
      expect(result.modules.map((module) => module.image)).toEqual([{ upload_id: 'img1' }, null]);
      expect(prisma.course.findFirst.mock.calls[0][0].where).toEqual({
        slug: 'guide-course',
        is_published: true,
      });
      expect(result).toMatchObject({
        modules_count: 2,
        lessons_count: 3,
        total_video_seconds: 420,
      });
      expect(result.installment_options.map((option) => option.months)).toEqual([3, 6]);
      expect(result.installment_options[0]).toEqual({ months: 3, first_amount: 500000.5, monthly_amount: 500000, total: 1500000.5 });
      expect(result.modules[0]).toMatchObject({
        lessons_count: 2,
        has_test: true,
      });
      expect(result.modules[1]).toMatchObject({
        lessons_count: 1,
        has_test: false,
      });
    });

    it('looks a uuid up by id or slug', async () => {
      prisma.course.findFirst.mockResolvedValue(row);
      await service.findPublicDetail(uuid);
      expect(prisma.course.findFirst.mock.calls[0][0].where).toEqual({
        OR: [{ id: uuid }, { slug: uuid }],
        is_published: true,
      });
    });

    it('throws when the course is missing or unpublished', async () => {
      prisma.course.findFirst.mockResolvedValue(null);
      await expect(service.findPublicDetail('nope')).rejects.toThrow(NotFoundException);
    });
  });
});
