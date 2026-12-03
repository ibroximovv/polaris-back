import { BadRequestException, NotFoundException, UnsupportedMediaTypeException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { UploadsService } from '../uploads/uploads.service';
import { makeUpload } from '../uploads/uploads.test-helpers';
import { type CourseModuleWithMedia, CourseModulesService } from './course-modules.service';

const date = new Date('2026-01-01T00:00:00.000Z');
const IMG = '11111111-1111-4111-8111-111111111111';
const DOC_A = '22222222-2222-4222-8222-222222222222';
const DOC_B = '33333333-3333-4333-8333-333333333333';
const DOC_C = '44444444-4444-4444-8444-444444444444';

function makeModule(overrides: Partial<CourseModuleWithMedia> = {}): CourseModuleWithMedia {
  return {
    id: 'm1',
    course_id: 'c1',
    title: 'Module 1',
    description: null,
    image_upload_id: IMG,
    position: 0,
    created_at: date,
    updated_at: date,
    image: makeUpload({ id: IMG, mime_type: 'image/png' }),
    files: [{ upload: makeUpload({ id: DOC_A, mime_type: 'application/pdf' }) }],
    ...overrides,
  };
}

describe('CourseModulesService', () => {
  const prisma = {
    courseModule: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    courseModuleFile: { deleteMany: jest.fn(), upsert: jest.fn() },
    $transaction: jest.fn(),
  };
  const uploads = {
    getAttachable: jest.fn(),
    deleteUploads: jest.fn(),
    toMediaFile: jest.fn(),
  };
  let service: CourseModulesService;

  beforeEach(async () => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
    uploads.toMediaFile.mockImplementation((upload: { id: string }) => Promise.resolve({ upload_id: upload.id }));
    const moduleRef = await Test.createTestingModule({
      providers: [
        CourseModulesService,
        { provide: PrismaService, useValue: prisma },
        { provide: UploadsService, useValue: uploads },
      ],
    }).compile();
    service = moduleRef.get(CourseModulesService);
  });

  describe('create', () => {
    it('checks the uploads and creates the module with its image and files in order', async () => {
      prisma.courseModule.create.mockResolvedValue(makeModule());
      const result = await service.create({ course_id: 'c1', title: 'Module 1', image_upload_id: IMG, file_upload_ids: [DOC_A, DOC_B] });
      expect(uploads.getAttachable).toHaveBeenCalledWith(IMG, 'image');
      expect(uploads.getAttachable).toHaveBeenCalledWith(DOC_A, 'material');
      expect(prisma.courseModule.create.mock.calls[0][0].data).toMatchObject({
        image_upload_id: IMG,
        files: { create: [{ upload_id: DOC_A, position: 0 }, { upload_id: DOC_B, position: 1 }] },
      });
      expect(result).toMatchObject({ id: 'm1', image: { upload_id: IMG }, files: [{ upload_id: DOC_A }] });
    });

    it('rejects a non-image cover before writing', async () => {
      uploads.getAttachable.mockRejectedValueOnce(new UnsupportedMediaTypeException());
      await expect(service.create({ course_id: 'c1', title: 'M', image_upload_id: DOC_A })).rejects.toThrow(
        UnsupportedMediaTypeException,
      );
      expect(prisma.courseModule.create).not.toHaveBeenCalled();
    });

    it('rejects the image listed as a file too', async () => {
      await expect(
        service.create({ course_id: 'c1', title: 'M', image_upload_id: IMG, file_upload_ids: [IMG] }),
      ).rejects.toThrow(BadRequestException);
    });

    it('maps an unknown course (P2003) to BadRequestException', async () => {
      prisma.courseModule.create.mockRejectedValue({ code: 'P2003' });
      await expect(service.create({ course_id: 'nope', title: 'X', image_upload_id: IMG })).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('update', () => {
    it('replaces the image and syncs files, then deletes dropped uploads', async () => {
      prisma.courseModule.findUnique.mockResolvedValue(
        makeModule({
          files: [{ upload: makeUpload({ id: DOC_A }) }, { upload: makeUpload({ id: DOC_B }) }],
        }),
      );
      const newImage = '55555555-5555-4555-8555-555555555555';
      await service.update('m1', { title: 'New', image_upload_id: newImage, file_upload_ids: [DOC_B, DOC_C] });
      expect(uploads.getAttachable).toHaveBeenCalledWith(newImage, 'image');
      expect(uploads.getAttachable).toHaveBeenCalledWith(DOC_C, 'material');
      expect(uploads.getAttachable).not.toHaveBeenCalledWith(DOC_B, 'material');
      expect(prisma.courseModule.update.mock.calls[0][0].data).toMatchObject({ title: 'New', image_upload_id: newImage });
      expect(prisma.courseModuleFile.deleteMany).toHaveBeenCalledWith({
        where: { module_id: 'm1', upload_id: { in: [DOC_A] } },
      });
      expect(prisma.courseModuleFile.upsert.mock.calls.map(([arg]) => [arg.where.upload_id, arg.update.position])).toEqual([
        [DOC_B, 0],
        [DOC_C, 1],
      ]);
      expect(uploads.deleteUploads).toHaveBeenCalledWith([IMG, DOC_A]);
    });

    it('keeps media when only fields change', async () => {
      prisma.courseModule.findUnique.mockResolvedValue(makeModule());
      await service.update('m1', { title: 'New' });
      expect(uploads.getAttachable).not.toHaveBeenCalled();
      expect(prisma.courseModuleFile.upsert).not.toHaveBeenCalled();
      expect(uploads.deleteUploads).toHaveBeenCalledWith([]);
    });

    it('throws NotFoundException for a missing module', async () => {
      prisma.courseModule.findUnique.mockResolvedValue(null);
      await expect(service.update('nope', { title: 'X' })).rejects.toThrow(new NotFoundException('Module #nope not found'));
    });
  });

  describe('findAll / findOne', () => {
    it('returns modules with signed media', async () => {
      prisma.courseModule.findMany.mockResolvedValue([makeModule()]);
      prisma.courseModule.count.mockResolvedValue(1);
      const result = await service.findAll({ page: 1, limit: 20, sort_order: 'desc' });
      expect(result.data[0]).toMatchObject({ image: { upload_id: IMG }, files: [{ upload_id: DOC_A }] });
      expect(result.meta.total).toBe(1);
    });

    it('rejects an unknown sort field', async () => {
      await expect(service.findAll({ page: 1, limit: 20, sort_order: 'desc', sort_by: 'secret' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('404s for an unknown module', async () => {
      prisma.courseModule.findUnique.mockResolvedValue(null);
      await expect(service.findOne('nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('deletes the module and then its image and file uploads', async () => {
      prisma.courseModule.findUnique.mockResolvedValue(makeModule());
      await service.remove('m1');
      expect(prisma.courseModule.delete).toHaveBeenCalledWith({ where: { id: 'm1' } });
      expect(uploads.deleteUploads).toHaveBeenCalledWith([IMG, DOC_A]);
    });

    it('404s for an unknown module', async () => {
      prisma.courseModule.findUnique.mockResolvedValue(null);
      await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
      expect(uploads.deleteUploads).not.toHaveBeenCalled();
    });
  });
});
