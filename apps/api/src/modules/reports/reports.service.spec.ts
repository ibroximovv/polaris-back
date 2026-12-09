import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import ExcelJS from 'exceljs';
import { PrismaService } from '../../prisma/prisma.service';
import { CertificatesService } from '../certificates/certificates.service';
import { ProgressService } from '../progress/progress.service';
import { ReportsService } from './reports.service';

const date = new Date('2026-01-01T00:00:00.000Z');
const user = {
  id: 'u1',
  full_name: 'Aziz Karimov',
  phone: '+998901234567',
  email: null,
  created_at: date,
  last_login_at: null,
  phone_verified_at: date,
  is_active: true,
};

async function readSheet(buffer: Buffer): Promise<unknown[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const rows: unknown[][] = [];
  workbook.worksheets[0].eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
  return rows;
}

describe('ReportsService', () => {
  const count = jest.fn();
  const prisma = {
    user: { count, findMany: jest.fn() },
    course: { count: jest.fn(), findUnique: jest.fn() },
    lessonProgress: { count: jest.fn() },
    testAttempt: { count: jest.fn(), aggregate: jest.fn() },
    submission: { count: jest.fn() },
    certificate: { count: jest.fn() },
    order: { aggregate: jest.fn(), count: jest.fn(), findMany: jest.fn() },
    installmentPlan: { count: jest.fn() },
    $queryRaw: jest.fn(),
  };
  const progress = { getCourseProgress: jest.fn() };
  const certificates = { evaluate: jest.fn() };
  let service: ReportsService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ProgressService, useValue: progress },
        { provide: CertificatesService, useValue: certificates },
      ],
    }).compile();
    service = moduleRef.get(ReportsService);
  });

  it('dashboard collects every figure', async () => {
    count.mockResolvedValue(5);
    prisma.course.count.mockResolvedValue(2);
    prisma.lessonProgress.count.mockResolvedValue(7);
    prisma.testAttempt.count.mockResolvedValue(9);
    prisma.testAttempt.aggregate.mockResolvedValue({ _avg: { percent: 71.6 } });
    prisma.submission.count.mockResolvedValue(1);
    prisma.certificate.count.mockResolvedValue(3);
    prisma.$queryRaw.mockResolvedValue([{ day: '2026-01-10', count: 2 }]);
    prisma.order.aggregate
      .mockResolvedValueOnce({ _sum: { amount: 3000000 } })
      .mockResolvedValueOnce({ _sum: { amount: 1500000 }, _count: 1 })
      .mockResolvedValueOnce({ _sum: { amount: 500000 }, _count: 2 });
    prisma.order.count.mockResolvedValue(4);
    prisma.installmentPlan.count.mockResolvedValue(3);
    prisma.order.findMany.mockResolvedValue([{ user_id: 'u1' }]);

    const stats = await service.dashboard(new Date('2026-01-10T06:00:00.000Z'));
    expect(stats.students.total).toBe(5);
    expect(stats.learning).toMatchObject({ courses: 2, lessons_completed_7d: 7, average_test_percent_30d: 72 });
    expect(stats.payments).toEqual({
      revenue_total: 3000000,
      revenue_30d: 1500000,
      paid_orders_30d: 1,
      pending_orders: 4,
      active_installment_plans: 3,
      overdue_installments: 2,
      overdue_amount: 500000,
      debtors: 1,
    });
    expect(stats.registrations_30d).toHaveLength(30);
    expect(stats.registrations_30d[29]).toEqual({ date: '2026-01-10', count: 2 });
  });

  it('exports every student', async () => {
    prisma.user.findMany.mockResolvedValue([user]);
    const file = await service.exportStudents();
    expect(file.file_name).toMatch(/^students-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const rows = await readSheet(file.buffer);
    expect(rows[0][0]).toBe('F.I.Sh.');
    expect(rows[1].slice(0, 2)).toEqual(['Aziz Karimov', '+998901234567']);
  });

  it('adds course columns', async () => {
    prisma.course.findUnique.mockResolvedValue({ title: 'Gid kursi' });
    prisma.user.findMany.mockResolvedValue([user]);
    progress.getCourseProgress.mockResolvedValue({
      percent: 50,
      completed_lessons: 10,
      total_lessons: 20,
      completed_modules: 4,
      total_modules: 8,
    });
    certificates.evaluate.mockResolvedValue({ test_score: 80, assignment_score: null, final_score: 80, status: 'ELIGIBLE' });
    const file = await service.exportStudents('c1');
    expect(file.file_name).toMatch(/^students-gid-kursi-/);
    const rows = await readSheet(file.buffer);
    expect(rows[1].slice(7)).toEqual([50, '10/20', '4/8', 80, '', 80, 'Olishga tayyor']);
  });

  it('rejects an unknown course', async () => {
    prisma.course.findUnique.mockResolvedValue(null);
    await expect(service.exportStudents('x')).rejects.toThrow(NotFoundException);
  });
});
