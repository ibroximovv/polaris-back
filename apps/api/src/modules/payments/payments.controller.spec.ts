import { Test } from '@nestjs/testing';
import type { AuthUser } from '../auth/auth.types';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

describe('PaymentsController', () => {
  const service = {
    checkout: jest.fn(),
    createForPayme: jest.fn(),
    payOrder: jest.fn(),
    listMyPlans: jest.fn(),
    findPlans: jest.fn(),
    getPlan: jest.fn(),
    findClickTransactions: jest.fn(),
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

  it('creates a test order for Payme', async () => {
    const admin: AuthUser = { id: 'a1', role: 'ADMIN' };
    service.createForPayme.mockResolvedValue({ payme: { amount: 100 } });
    await expect(controller.createForPayme(admin, { course_id: 'c1' })).resolves.toEqual({ payme: { amount: 100 } });
    expect(service.createForPayme).toHaveBeenCalledWith(admin, { course_id: 'c1' });
  });

  it('delegates the installment and Click routes', async () => {
    service.payOrder.mockResolvedValue({ checkout_url: 'y' });
    service.listMyPlans.mockResolvedValue([]);
    service.findPlans.mockResolvedValue({ data: [] });
    service.getPlan.mockResolvedValue({ id: 'p1' });
    service.findClickTransactions.mockResolvedValue({ data: [] });

    await expect(controller.payOrder(user, 'o2', { provider: 'click' })).resolves.toEqual({ checkout_url: 'y' });
    await expect(controller.listMyPlans(user)).resolves.toEqual([]);
    await expect(controller.findPlans(query)).resolves.toEqual({ data: [] });
    await expect(controller.getPlan(user, 'p1')).resolves.toEqual({ id: 'p1' });
    await expect(controller.findClickTransactions(query)).resolves.toEqual({ data: [] });

    expect(service.payOrder).toHaveBeenCalledWith(user, 'o2', { provider: 'click' });
    expect(service.listMyPlans).toHaveBeenCalledWith('u1');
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
