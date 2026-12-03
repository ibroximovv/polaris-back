import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { UploadsService } from '../uploads/uploads.service';
import { makeUpload } from '../uploads/uploads.test-helpers';
import { LessonHlsService } from './lesson-hls.service';
import { LessonMediaService } from './lesson-media.service';
import { makeMaterial, makeVideo } from './lesson-media.test-helpers';

const VIDEO_UPLOAD = '11111111-1111-4111-8111-111111111111';
const PDF_UPLOAD = '22222222-2222-4222-8222-222222222222';
const PNG_UPLOAD = '33333333-3333-4333-8333-333333333333';

describe('LessonMediaService', () => {
  const prisma = {
    lesson: { findUnique: jest.fn() },
    lessonVideo: { findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn(), delete: jest.fn() },
    lessonMaterial: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      aggregate: jest.fn(),
    },
    $transaction: jest.fn((items: Promise<unknown>[]) => Promise.all(items)),
  };
  const uploads = { getAttachable: jest.fn(), deleteUploads: jest.fn(), signedUrl: jest.fn() };
  const hls = { enqueue: jest.fn(), removeFiles: jest.fn(), retry: jest.fn() };
  let service: LessonMediaService;

  beforeEach(async () => {
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((items: Promise<unknown>[]) => Promise.all(items));
    prisma.lesson.findUnique.mockResolvedValue({ id: 'l1' });
    prisma.lessonVideo.findUnique.mockResolvedValue(null);
    prisma.lessonMaterial.aggregate.mockResolvedValue({ _max: { position: 1 } });
    prisma.lessonVideo.upsert.mockImplementation(({ create }) =>
      Promise.resolve(makeVideo({ ...create, upload: create.upload_id ? makeUpload({ id: create.upload_id }) : null })),
    );
    prisma.lessonVideo.update.mockImplementation(({ data }) => Promise.resolve(makeVideo(data)));
    prisma.lessonMaterial.create.mockImplementation(({ data }) =>
      Promise.resolve(makeMaterial({ id: `m-${data.position}`, ...data, upload: null })),
    );
    prisma.lessonMaterial.update.mockImplementation(({ where, data }) => Promise.resolve(makeMaterial({ id: where.id, ...data })));
    uploads.signedUrl.mockResolvedValue({ url: 'http://signed', expires_at: new Date() });
    uploads.getAttachable.mockImplementation((id: string) =>
      Promise.resolve(
        makeUpload({
          id,
          mime_type: id === PNG_UPLOAD ? 'image/png' : id === PDF_UPLOAD ? 'application/pdf' : 'video/mp4',
        }),
      ),
    );
    const moduleRef = await Test.createTestingModule({
      providers: [
        LessonMediaService,
        { provide: PrismaService, useValue: prisma },
        { provide: UploadsService, useValue: uploads },
        { provide: LessonHlsService, useValue: hls },
      ],
    }).compile();
    service = moduleRef.get(LessonMediaService);
  });

  describe('setVideo', () => {
    it('attaches a video upload with its duration', async () => {
      const result = await service.setVideo('l1', { upload_id: VIDEO_UPLOAD, duration: 300, title: 'Kirish' });
      expect(uploads.getAttachable).toHaveBeenCalledWith(VIDEO_UPLOAD, 'video');
      expect(prisma.lessonVideo.upsert.mock.calls[0][0]).toMatchObject({
        where: { lesson_id: 'l1' },
        create: { lesson_id: 'l1', upload_id: VIDEO_UPLOAD, external_url: null, duration: 300, title: 'Kirish' },
      });
      expect(result).toMatchObject({ source: 'UPLOAD', upload_id: VIDEO_UPLOAD, url: 'http://signed' });
    });

    it('replaces the previous video and deletes its upload', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo({ upload_id: 'old' }));
      await service.setVideo('l1', { upload_id: VIDEO_UPLOAD });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['old']);
    });

    it('keeps the upload when the same one is sent again', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo({ upload_id: VIDEO_UPLOAD }));
      await service.setVideo('l1', { upload_id: VIDEO_UPLOAD, duration: 100 });
      expect(uploads.getAttachable).not.toHaveBeenCalled();
      expect(uploads.deleteUploads).not.toHaveBeenCalled();
    });

    it('sets an external link', async () => {
      const result = await service.setVideo('l1', { url: 'https://cdn.x/v.m3u8', duration: 120 });
      expect(result).toMatchObject({ source: 'LINK', url: 'https://cdn.x/v.m3u8', url_expires_at: null });
      expect(uploads.signedUrl).not.toHaveBeenCalled();
    });

    it('needs exactly one of upload_id and url', async () => {
      await expect(service.setVideo('l1', {})).rejects.toThrow(BadRequestException);
      await expect(service.setVideo('l1', { upload_id: VIDEO_UPLOAD, url: 'https://x' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('propagates upload checks and maps a concurrent attach to 409', async () => {
      uploads.getAttachable.mockRejectedValueOnce(new UnsupportedMediaTypeException());
      await expect(service.setVideo('l1', { upload_id: PDF_UPLOAD })).rejects.toThrow(UnsupportedMediaTypeException);
      prisma.lessonVideo.upsert.mockRejectedValueOnce({ code: 'P2002' });
      await expect(service.setVideo('l1', { upload_id: VIDEO_UPLOAD })).rejects.toThrow(ConflictException);
    });

    it('404s for an unknown lesson', async () => {
      prisma.lesson.findUnique.mockResolvedValue(null);
      await expect(service.setVideo('nope', { url: 'https://x' })).rejects.toThrow(NotFoundException);
    });
  });

  describe('removeVideo', () => {
    it('removes the video with its upload', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo());
      await service.removeVideo('l1');
      expect(prisma.lessonVideo.delete).toHaveBeenCalledWith({ where: { lesson_id: 'l1' } });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['up1']);
    });

    it('404s when the lesson has no video', async () => {
      await expect(service.removeVideo('l1')).rejects.toThrow(new NotFoundException('Lesson #l1 has no video'));
    });
  });

  describe('materials', () => {
    it('lists materials with signed links for uploads and plain links otherwise', async () => {
      prisma.lessonMaterial.findMany.mockResolvedValue([
        makeMaterial(),
        makeMaterial({ id: 'lnk', upload: null, upload_id: null, external_url: 'https://x/a.pdf' }),
      ]);
      const result = await service.listMaterials('l1');
      expect(result.map((item) => item.url)).toEqual(['http://signed', 'https://x/a.pdf']);
    });

    it('updates and removes a material with its upload', async () => {
      prisma.lessonMaterial.findUnique.mockResolvedValue(makeMaterial());
      await expect(service.updateMaterial('mt1', { title: 'New' })).resolves.toMatchObject({ title: 'New' });
      await service.removeMaterial('mt1');
      expect(prisma.lessonMaterial.delete).toHaveBeenCalledWith({ where: { id: 'mt1' } });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['doc1']);
    });

    it('404s for an unknown material', async () => {
      prisma.lessonMaterial.findUnique.mockResolvedValue(null);
      await expect(service.updateMaterial('nope', {})).rejects.toThrow(new NotFoundException('Material #nope not found'));
      await expect(service.removeMaterial('nope')).rejects.toThrow(NotFoundException);
    });

    describe('reorderMaterials', () => {
      beforeEach(() => {
        prisma.lessonMaterial.findMany.mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }]).mockResolvedValueOnce([]);
      });

      it('writes the new positions', async () => {
        await service.reorderMaterials('l1', { material_ids: ['b', 'a'] });
        expect(prisma.lessonMaterial.update).toHaveBeenCalledWith({ where: { id: 'b' }, data: { position: 0 } });
        expect(prisma.lessonMaterial.update).toHaveBeenCalledWith({ where: { id: 'a' }, data: { position: 1 } });
      });

      it('requires exactly the materials of the lesson', async () => {
        await expect(service.reorderMaterials('l1', { material_ids: ['a', 'x'] })).rejects.toThrow(
          new BadRequestException('Material #x does not belong to lesson #l1'),
        );
      });

      it('rejects a partial list', async () => {
        await expect(service.reorderMaterials('l1', { material_ids: ['a'] })).rejects.toThrow(
          new BadRequestException('material_ids must list all 2 materials of the lesson'),
        );
      });
    });
  });

  describe('checkMedia', () => {
    it('checks every new upload against its target', async () => {
      await service.checkMedia(null, {
        video: { upload_id: VIDEO_UPLOAD },
        image_upload_ids: [PNG_UPLOAD],
        file_upload_ids: [PDF_UPLOAD],
      });
      expect(uploads.getAttachable.mock.calls).toEqual([
        [VIDEO_UPLOAD, 'video'],
        [PNG_UPLOAD, 'image'],
        [PDF_UPLOAD, 'material'],
      ]);
    });

    it('skips uploads already attached to the lesson', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue({ upload_id: VIDEO_UPLOAD });
      prisma.lessonMaterial.findMany.mockResolvedValue([{ upload_id: PDF_UPLOAD }]);
      await service.checkMedia('l1', { video: { upload_id: VIDEO_UPLOAD }, file_upload_ids: [PDF_UPLOAD] });
      expect(uploads.getAttachable).not.toHaveBeenCalled();
    });

    it('rejects a video without exactly one source and repeated uploads', async () => {
      await expect(service.checkMedia(null, { video: { title: 'x' } })).rejects.toThrow(BadRequestException);
      await expect(
        service.checkMedia(null, { image_upload_ids: [PNG_UPLOAD], file_upload_ids: [PNG_UPLOAD] }),
      ).rejects.toThrow(new BadRequestException('An upload is listed more than once'));
    });

    it('propagates a wrong upload type', async () => {
      uploads.getAttachable.mockRejectedValueOnce(new UnsupportedMediaTypeException());
      await expect(service.checkMedia(null, { file_upload_ids: [VIDEO_UPLOAD] })).rejects.toThrow(
        UnsupportedMediaTypeException,
      );
    });
  });

  describe('applyMedia / syncMaterials', () => {
    const tx = {
      lessonMaterial: { deleteMany: jest.fn(), update: jest.fn(), create: jest.fn() },
    };

    beforeEach(() => {
      tx.lessonMaterial.deleteMany.mockReset();
      tx.lessonMaterial.update.mockReset();
      tx.lessonMaterial.create.mockReset();
      (prisma.$transaction as jest.Mock).mockImplementation((fn: (client: typeof tx) => Promise<unknown>) => fn(tx));
    });

    it('sets the video, removes it on null and does nothing when absent', async () => {
      await service.applyMedia('l1', { video: { url: 'https://x/v.mp4' } });
      expect(prisma.lessonVideo.upsert).toHaveBeenCalled();
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo());
      await service.applyMedia('l1', { video: null });
      expect(prisma.lessonVideo.delete).toHaveBeenCalledWith({ where: { lesson_id: 'l1' } });
      prisma.lessonVideo.delete.mockClear();
      await service.applyMedia('l1', {});
      expect(prisma.lessonVideo.delete).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('replaces the listed type, keeps the other one and orders images, files, then links', async () => {
      prisma.lessonMaterial.findMany.mockResolvedValue([
        makeMaterial({ id: 'img-old', type: 'IMAGE', upload_id: 'img-old-up' }),
        makeMaterial({ id: 'doc', type: 'FILE', upload_id: PDF_UPLOAD }),
        makeMaterial({ id: 'lnk', upload_id: null, upload: null, external_url: 'https://x/a.pdf' }),
      ]);
      await service.syncMaterials('l1', [PNG_UPLOAD], undefined);
      expect(tx.lessonMaterial.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['img-old'] } } });
      expect(tx.lessonMaterial.create).toHaveBeenCalledWith({
        data: { lesson_id: 'l1', upload_id: PNG_UPLOAD, type: 'IMAGE', position: 0 },
      });
      expect(tx.lessonMaterial.update).toHaveBeenCalledWith({
        where: { upload_id: PDF_UPLOAD },
        data: { type: 'FILE', position: 1 },
      });
      expect(tx.lessonMaterial.update).toHaveBeenCalledWith({ where: { id: 'lnk' }, data: { position: 2 } });
      expect(uploads.deleteUploads).toHaveBeenCalledWith(['img-old-up']);
    });

    it('maps a concurrent attach to 409', async () => {
      prisma.lessonMaterial.findMany.mockResolvedValue([]);
      prisma.$transaction.mockRejectedValue({ code: 'P2002' });
      await expect(service.syncMaterials('l1', undefined, [PDF_UPLOAD])).rejects.toThrow(ConflictException);
      expect(uploads.deleteUploads).not.toHaveBeenCalled();
    });
  });

  it('uploadIdsOfLesson lists the video and material uploads', async () => {
    prisma.lessonVideo.findUnique.mockResolvedValue({ upload_id: 'v' });
    prisma.lessonMaterial.findMany.mockResolvedValue([{ upload_id: 'a' }, { upload_id: null }]);
    await expect(service.uploadIdsOfLesson('l1')).resolves.toEqual(['v', 'a']);
  });

  describe('HLS', () => {
    it('queues a new uploaded video and drops the old HLS files', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo({ upload_id: 'old', hls_prefix: 'hls/v1/old' }));
      const result = await service.setVideo('l1', { upload_id: VIDEO_UPLOAD, duration: 300 });
      expect(hls.removeFiles).toHaveBeenCalledWith('hls/v1/old');
      expect(hls.enqueue).toHaveBeenCalledWith('v1', VIDEO_UPLOAD);
      expect(result.hls_status).toBe('PENDING');
      expect(prisma.lessonVideo.upsert.mock.calls[0][0].update).toMatchObject({ hls_status: 'NONE', hls_prefix: null });
    });

    it('keeps HLS when the same upload is sent again', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo({ upload_id: VIDEO_UPLOAD, hls_status: 'READY' }));
      await service.setVideo('l1', { upload_id: VIDEO_UPLOAD, duration: 300 });
      expect(hls.enqueue).not.toHaveBeenCalled();
      expect(prisma.lessonVideo.upsert.mock.calls[0][0].update).not.toHaveProperty('hls_status');
    });

    it('does not transcode external links', async () => {
      await service.setVideo('l1', { url: 'https://cdn.x/v.mp4' });
      expect(hls.enqueue).not.toHaveBeenCalled();
    });

    it('removes HLS files with the video and retries on request', async () => {
      prisma.lessonVideo.findUnique.mockResolvedValue(makeVideo({ hls_prefix: 'hls/v1/up1' }));
      await service.removeVideo('l1');
      expect(hls.removeFiles).toHaveBeenCalledWith('hls/v1/up1');
      await service.retryHls('l1');
      expect(hls.retry).toHaveBeenCalledWith('l1');
    });
  });
});
