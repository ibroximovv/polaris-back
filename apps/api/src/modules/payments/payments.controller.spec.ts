import { Test } from '@nestjs/testing';
import type { AuthUser } from '../auth/auth.types';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

describe('PaymentsController', () => {
  const service = {
    checkout: jest.fn(),
    getCourseAccess: jest.fn(),
    listMine: jest.fn(),
    findAll: jest.fn(),
    findTransactions: jest.fn(),
    getOne: jest.fn(),
    cancel: jest.fn(),
  };
  const user: AuthUser = { id: 'u1', role: 'USER' };
  const query = { page: 1, limit: 20, sort_order: 'desc' as const };
  let controller: PaymentsController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [{ provide: PaymentsService, useValue: service }],
    }).compile();
    controller = moduleRef.get(PaymentsController);
  });

  it('starts a checkout', async () => {
    service.checkout.mockResolvedValue({ checkout_url: 'x' });
    await expect(controller.checkout(user, { course_id: 'c1' })).resolves.toEqual({ checkout_url: 'x' });
    expect(service.checkout).toHaveBeenCalledWith(user, { course_id: 'c1' });
  });

  it('delegates the read and cancel routes', async () => {
    service.getCourseAccess.mockResolvedValue({ has_access: true });
    service.listMine.mockResolvedValue({ data: [] });
    service.findAll.mockResolvedValue({ data: [] });
    service.findTransactions.mockResolvedValue({ data: [] });
    service.getOne.mockResolvedValue({ id: 'o1' });
    service.cancel.mockResolvedValue({ id: 'o1', status: 'CANCELLED' });

    await expect(controller.getCourseAccess(user, 'c1')).resolves.toEqual({ has_access: true });
    await expect(controller.listMine(user, query)).resolves.toEqual({ data: [] });
    await expect(controller.findAll(query)).resolves.toEqual({ data: [] });
    await expect(controller.findTransactions(query)).resolves.toEqual({ data: [] });
    await expect(controller.getOne(user, 'o1')).resolves.toEqual({ id: 'o1' });
    await expect(controller.cancel(user, 'o1')).resolves.toEqual({ id: 'o1', status: 'CANCELLED' });

    expect(service.listMine).toHaveBeenCalledWith('u1', query);
    expect(service.cancel).toHaveBeenCalledWith('u1', 'o1');
  });
});
