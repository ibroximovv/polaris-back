import { StreamableFile } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

describe('ReportsController', () => {
  const service = { dashboard: jest.fn(), exportStudents: jest.fn() };
  let controller: ReportsController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [{ provide: ReportsService, useValue: service }],
    }).compile();
    controller = moduleRef.get(ReportsController);
  });

  it('returns the dashboard and the Excel file', async () => {
    service.dashboard.mockResolvedValue('stats');
    service.exportStudents.mockResolvedValue({ file_name: 'students.xlsx', buffer: Buffer.from('x') });
    await expect(controller.dashboard()).resolves.toBe('stats');
    const file = await controller.exportStudents({ course_id: 'c1' });
    expect(file).toBeInstanceOf(StreamableFile);
    expect(file.getHeaders().disposition).toBe('attachment; filename="students.xlsx"');
    expect(service.exportStudents).toHaveBeenCalledWith('c1');
  });
});
