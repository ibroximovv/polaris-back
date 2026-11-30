import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { type FaqRecord, FaqsService, toFaqResponse } from './faqs.service';

const date = new Date('2026-01-01T00:00:00.000Z');
const faq = (overrides: Partial<FaqRecord> = {}): FaqRecord => ({
  id: 'f1',
  question: 'How long?',
  answer: '8 modules',
  position: 0,
  is_published: true,
  created_at: date,
  updated_at: date,
  ...overrides,
});

describe('FaqsService', () => {
  const prisma = {
    faq: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  let service: FaqsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [FaqsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(FaqsService);
  });

  it('toFaqResponse serializes dates', () => {
    expect(toFaqResponse(faq())).toMatchObject({ id: 'f1', created_at: date.toISOString() });
  });

  describe('list', () => {
    it('returns only published items for the site', async () => {
      prisma.faq.findMany.mockResolvedValue([faq()]);
      await expect(service.list(false)).resolves.toHaveLength(1);
      expect(prisma.faq.findMany.mock.calls[0][0].where).toEqual({ is_published: true });
    });

    it('includes drafts for admins', async () => {
      prisma.faq.findMany.mockResolvedValue([]);
      await service.list(true);
      expect(prisma.faq.findMany.mock.calls[0][0].where).toEqual({});
    });
  });

  describe('create', () => {
    it('puts a new item last when position is omitted', async () => {
      prisma.faq.findFirst.mockResolvedValue({ position: 4 });
      prisma.faq.create.mockImplementation(async ({ data }) => faq(data));
      await expect(service.create({ question: 'Q', answer: 'A' })).resolves.toMatchObject({ position: 5 });
    });

    it('keeps an explicit position', async () => {
      prisma.faq.create.mockImplementation(async ({ data }) => faq(data));
      await expect(service.create({ question: 'Q', answer: 'A', position: 2 })).resolves.toMatchObject({ position: 2 });
      expect(prisma.faq.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('reorder', () => {
    it('sets positions in the given order', async () => {
      prisma.faq.findMany.mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }]).mockResolvedValueOnce([]);
      prisma.faq.update.mockImplementation((args) => args);
      await service.reorder(['b', 'a']);
      expect(prisma.$transaction).toHaveBeenCalledWith([
        { where: { id: 'b' }, data: { position: 0 } },
        { where: { id: 'a' }, data: { position: 1 } },
      ]);
    });

    it('rejects a list that is not every FAQ', async () => {
      prisma.faq.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
      await expect(service.reorder(['a'])).rejects.toThrow(BadRequestException);
      await expect(service.reorder(['a', 'x'])).rejects.toThrow(BadRequestException);
    });
  });

  it('update throws for a missing FAQ', async () => {
    prisma.faq.findUnique.mockResolvedValue(null);
    await expect(service.update('f9', { question: 'Q' })).rejects.toThrow(NotFoundException);
  });
});
