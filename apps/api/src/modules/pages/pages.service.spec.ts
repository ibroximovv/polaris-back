import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { type PageRecord, PagesService, toPageResponse } from './pages.service';

const date = new Date('2026-01-01T00:00:00.000Z');
const page: PageRecord = {
  id: 'p1',
  slug: 'contacts',
  title: 'Aloqa',
  content: '# Aloqa',
  meta_title: null,
  meta_description: null,
  is_published: true,
  created_at: date,
  updated_at: date,
};

describe('PagesService', () => {
  const prisma = {
    page: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
  let service: PagesService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [PagesService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(PagesService);
  });

  it('toPageResponse serializes dates', () => {
    expect(toPageResponse(page)).toMatchObject({ slug: 'contacts', content: '# Aloqa', created_at: date.toISOString() });
  });

  describe('list', () => {
    it('returns published pages without content', async () => {
      const summary = { ...page } as Partial<PageRecord>;
      delete summary.content;
      delete summary.created_at;
      prisma.page.findMany.mockResolvedValue([summary]);
      const result = await service.list(false);
      expect(result[0]).not.toHaveProperty('content');
      expect(prisma.page.findMany.mock.calls[0][0].where).toEqual({ is_published: true });
    });

    it('includes drafts for admins', async () => {
      prisma.page.findMany.mockResolvedValue([]);
      await service.list(true);
      expect(prisma.page.findMany.mock.calls[0][0].where).toEqual({});
    });
  });

  describe('findPublishedBySlug', () => {
    it('returns a published page', async () => {
      prisma.page.findFirst.mockResolvedValue(page);
      await expect(service.findPublishedBySlug('Contacts')).resolves.toMatchObject({ id: 'p1' });
      expect(prisma.page.findFirst).toHaveBeenCalledWith({ where: { slug: 'contacts', is_published: true } });
    });

    it('throws for a missing or draft page', async () => {
      prisma.page.findFirst.mockResolvedValue(null);
      await expect(service.findPublishedBySlug('nope')).rejects.toThrow(NotFoundException);
    });
  });

  it('create maps a taken slug to 409', async () => {
    prisma.page.create.mockRejectedValue({ code: 'P2002', meta: { target: ['slug'] } });
    await expect(service.create({ slug: 'contacts', title: 'Aloqa' })).rejects.toThrow(ConflictException);
  });
});
