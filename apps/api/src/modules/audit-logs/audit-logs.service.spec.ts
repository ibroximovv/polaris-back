import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditLogsService } from './audit-logs.service';

describe('AuditLogsService', () => {
  const prisma = { auditLog: { create: jest.fn(), findMany: jest.fn(), count: jest.fn() } };
  let service: AuditLogsService;
  const entry = {
    actor_id: 'a1',
    actor_role: 'ADMIN' as const,
    action: 'POST /api/v1/faqs',
    entity: 'faqs',
    entity_id: 'f1',
    changes: null,
    status_code: 201,
    ip: null,
    user_agent: null,
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [AuditLogsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(AuditLogsService);
  });

  it('record writes without blocking and swallows errors', async () => {
    prisma.auditLog.create.mockRejectedValue(new Error('db down'));
    expect(() => service.record(entry)).not.toThrow();
    await new Promise((resolve) => setImmediate(resolve));
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });

  it('findAll filters and maps rows', async () => {
    const date = new Date('2026-01-01T00:00:00.000Z');
    prisma.auditLog.findMany.mockResolvedValue([{ ...entry, id: 'l1', actor: null, created_at: date }]);
    prisma.auditLog.count.mockResolvedValue(1);
    const result = await service.findAll({
      page: 1,
      limit: 20,
      sort_order: 'desc',
      entity: 'faqs',
      from: '2026-01-01T00:00:00.000Z',
    });
    expect(result.data[0]).toMatchObject({ id: 'l1', created_at: date.toISOString() });
    expect(prisma.auditLog.findMany.mock.calls[0][0].where).toEqual({ entity: 'faqs', created_at: { gte: date } });
  });
});
