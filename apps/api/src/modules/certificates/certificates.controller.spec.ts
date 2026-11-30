import { Test } from '@nestjs/testing';
import { CertificatesController } from './certificates.controller';
import { CertificatesService } from './certificates.service';

describe('CertificatesController', () => {
  const service = {
    getMine: jest.fn(),
    evaluate: jest.fn(),
    recalculateCourse: jest.fn(),
    findAll: jest.fn(),
    issue: jest.fn(),
    revertIssue: jest.fn(),
  };
  const user = { id: 'u1', role: 'USER' as const };
  let controller: CertificatesController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [CertificatesController],
      providers: [{ provide: CertificatesService, useValue: service }],
    }).compile();
    controller = moduleRef.get(CertificatesController);
  });

  it('delegates every route to the service', async () => {
    service.getMine.mockResolvedValue('mine');
    service.evaluate.mockResolvedValue('student');
    service.recalculateCourse.mockResolvedValue({ checked: 1, eligible: 0 });
    service.findAll.mockResolvedValue('list');
    service.issue.mockResolvedValue('issued');
    service.revertIssue.mockResolvedValue('reverted');
    await expect(controller.getMine(user, 'c1')).resolves.toBe('mine');
    await expect(controller.getForStudent('c1', 'u2')).resolves.toBe('student');
    expect(service.evaluate).toHaveBeenCalledWith('u2', 'c1');
    await expect(controller.recalculate('c1')).resolves.toEqual({ checked: 1, eligible: 0 });
    await expect(controller.findAll({ page: 1, limit: 20, sort_order: 'desc' })).resolves.toBe('list');
    await expect(controller.issue(user, 'cert1', { note: 'n' })).resolves.toBe('issued');
    expect(service.issue).toHaveBeenCalledWith(user, 'cert1', 'n');
    await expect(controller.revert('cert1')).resolves.toBe('reverted');
  });
});
