import { Test } from '@nestjs/testing';
import { PrismaService } from '../../../prisma/prisma.service';
import { OrderPaymentService } from '../order-payment.service';
import { PAYME_CONFIG, type PaymeConfig } from './payme.config';
import { PAYME_TRANSACTION_TIMEOUT_MS, PaymeErrorCode } from './payme.constants';
import { PaymeError } from './payme.error';
import { PaymeService } from './payme.service';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const KEY = 'test-key&with:colon';

const order = (overrides: object = {}) => ({
  id: ORDER_ID,
  user_id: 'u1',
  course_id: 'c1',
  amount: 1500000,
  status: 'PENDING',
  plan_id: null,
  installment_number: null,
  course: { title: 'Gid kursi' },
  plan: null,
  ...overrides,
});

const settled = { id: ORDER_ID, user_id: 'u1', course_id: 'c1', plan_id: null, installment_number: null, course: { title: 'Gid kursi' }, plan: null };

const transaction = (overrides: object = {}) => ({
  id: 'tx-local',
  transaction_id: 'payme-1',
  order_id: ORDER_ID,
  amount: 1500000,
  state: 'CREATED',
  time: BigInt(Date.now()),
  create_time: BigInt(Date.now()),
  perform_time: null,
  cancel_time: null,
  reason: null,
  ...overrides,
});

const basic = (login: string, key: string): string => `Basic ${Buffer.from(`${login}:${key}`).toString('base64')}`;

async function expectPaymeError(promise: Promise<unknown>, code: number): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(PaymeError);
  await promise.catch((error: PaymeError) => expect(error.code).toBe(code));
}

describe('PaymeService', () => {
  const prisma = {
    paymeTransaction: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const orderPayment = {
    findOpenOrder: jest.fn(),
    payability: jest.fn(),
    markPaid: jest.fn(),
    markRefunded: jest.fn(),
    notifyPaid: jest.fn(),
    notifyRefunded: jest.fn(),
  };
  const config: PaymeConfig = {
    merchantId: 'merchant-1',
    key: KEY,
    accountField: 'order_id',
    checkoutUrl: 'https://checkout.test.paycom.uz',
    returnUrl: undefined,
    fiscal: null,
  };
  let service: PaymeService;

  beforeEach(async () => {
    jest.resetAllMocks();
    config.fiscal = null;
    config.key = KEY;
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
    orderPayment.payability.mockResolvedValue('ok');
    const moduleRef = await Test.createTestingModule({
      providers: [
        PaymeService,
        { provide: PrismaService, useValue: prisma },
        { provide: OrderPaymentService, useValue: orderPayment },
        { provide: PAYME_CONFIG, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(PaymeService);
  });

  describe('authorize', () => {
    it('accepts Paycom with the right key (the key may contain a colon)', () => {
      expect(() => service.authorize(basic('Paycom', KEY))).not.toThrow();
    });

    it.each([
      ['no header', undefined],
      ['not basic', 'Bearer x'],
      ['wrong key', basic('Paycom', 'nope')],
      ['wrong login', basic('Other', KEY)],
    ])('refuses %s with -32504', (_label, header) => {
      expect(() => service.authorize(header)).toThrow(
        expect.objectContaining({ code: PaymeErrorCode.INSUFFICIENT_PRIVILEGES }),
      );
    });

    it('refuses everything when PAYME_KEY is not set', () => {
      config.key = undefined;
      expect(() => service.authorize(basic('Paycom', KEY))).toThrow(PaymeError);
    });
  });

  describe('handle', () => {
    it('rejects an unknown method with -32601', async () => {
      await expectPaymeError(service.handle({ method: 'Nope' }), PaymeErrorCode.METHOD_NOT_FOUND);
    });
  });

  describe('checkPerformTransaction', () => {
    it('allows a pending order with the exact amount (tiyin)', async () => {
      orderPayment.findOpenOrder.mockResolvedValue(order());
      await expect(service.checkPerformTransaction({ order_id: ORDER_ID }, 150000000)).resolves.toEqual({ allow: true });
    });

    it('adds the fiscal receipt when an IKPU is configured', async () => {
      config.fiscal = { ikpuCode: '10305008003000000', packageCode: '1497087', vatPercent: 0, units: undefined };
      orderPayment.findOpenOrder.mockResolvedValue(order());
      const result = (await service.checkPerformTransaction({ order_id: ORDER_ID }, 150000000)) as {
        detail: { items: { price: number; count: number; code: string; package_code: string }[] };
      };
      expect(result.detail.items).toEqual([
        expect.objectContaining({ title: 'Gid kursi', price: 150000000, count: 1, code: '10305008003000000', package_code: '1497087' }),
      ]);
      expect(result.detail.items[0]).not.toHaveProperty('units');
    });

    it('names the month of an installment on the receipt', async () => {
      config.fiscal = { ikpuCode: '10305008003000000', packageCode: '1497087', vatPercent: 0, units: undefined };
      orderPayment.findOpenOrder.mockResolvedValue(
        order({ plan_id: 'p1', installment_number: 2, plan: { status: 'ACTIVE', months: 6 }, amount: 250000 }),
      );
      const result = (await service.checkPerformTransaction({ order_id: ORDER_ID }, 25000000)) as {
        detail: { items: { title: string }[] };
      };
      expect(result.detail.items[0].title).toBe('Gid kursi (2/6)');
    });

    it('rejects a wrong amount with -31001', async () => {
      orderPayment.findOpenOrder.mockResolvedValue(order());
      await expectPaymeError(service.checkPerformTransaction({ order_id: ORDER_ID }, 100), PaymeErrorCode.INVALID_AMOUNT);
    });

    it('rejects a non-uuid account without touching the database', async () => {
      await expectPaymeError(service.checkPerformTransaction({ order_id: '42' }, 100), PaymeErrorCode.ORDER_NOT_FOUND);
      expect(orderPayment.findOpenOrder).not.toHaveBeenCalled();
    });

    it('treats a missing or closed order as not found', async () => {
      orderPayment.findOpenOrder.mockResolvedValue(null);
      await expectPaymeError(
        service.checkPerformTransaction({ order_id: ORDER_ID }, 150000000),
        PaymeErrorCode.ORDER_NOT_FOUND,
      );
    });

    it('rejects a paid order (or a course the student already has) with -31052', async () => {
      orderPayment.findOpenOrder.mockResolvedValue(order({ status: 'PAID' }));
      orderPayment.payability.mockResolvedValue('paid');
      await expectPaymeError(service.checkPerformTransaction({ order_id: ORDER_ID }, 150000000), PaymeErrorCode.ORDER_ALREADY_PAID);
    });

    it('rejects an installment whose earlier month is unpaid with -31050', async () => {
      orderPayment.findOpenOrder.mockResolvedValue(order());
      orderPayment.payability.mockResolvedValue('blocked');
      await expectPaymeError(service.checkPerformTransaction({ order_id: ORDER_ID }, 150000000), PaymeErrorCode.ORDER_NOT_FOUND);
    });
  });

  describe('createTransaction', () => {
    it('creates a transaction under a row lock', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(null);
      orderPayment.findOpenOrder.mockResolvedValue(order());
      prisma.paymeTransaction.findFirst.mockResolvedValue(null);
      prisma.paymeTransaction.create.mockImplementation(({ data }) => Promise.resolve(transaction(data)));

      const result = await service.createTransaction('payme-1', Date.now(), 150000000, { order_id: ORDER_ID });

      expect(prisma.$queryRaw).toHaveBeenCalled();
      expect(prisma.paymeTransaction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ transaction_id: 'payme-1', order_id: ORDER_ID, amount: 1500000, state: 'CREATED' }),
      });
      expect(result).toEqual(expect.objectContaining({ transaction: 'tx-local', state: 1 }));
    });

    it('returns the same transaction for a repeated request', async () => {
      const existing = transaction();
      prisma.paymeTransaction.findUnique.mockResolvedValue(existing);
      await expect(service.createTransaction('payme-1', Date.now(), 150000000, { order_id: ORDER_ID })).resolves.toEqual({
        create_time: Number(existing.create_time),
        transaction: 'tx-local',
        state: 1,
      });
      expect(prisma.paymeTransaction.create).not.toHaveBeenCalled();
    });

    it('rejects a second live transaction for the order with -31051', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(null);
      orderPayment.findOpenOrder.mockResolvedValue(order());
      prisma.paymeTransaction.findFirst.mockResolvedValue(transaction({ transaction_id: 'payme-0' }));
      await expectPaymeError(
        service.createTransaction('payme-1', Date.now(), 150000000, { order_id: ORDER_ID }),
        PaymeErrorCode.ORDER_IN_PROGRESS,
      );
    });

    it('frees the order from an expired transaction and creates the new one', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(null);
      orderPayment.findOpenOrder.mockResolvedValue(order());
      const old = BigInt(Date.now() - PAYME_TRANSACTION_TIMEOUT_MS - 1000);
      prisma.paymeTransaction.findFirst.mockResolvedValue(transaction({ id: 'old', create_time: old }));
      prisma.paymeTransaction.create.mockImplementation(({ data }) => Promise.resolve(transaction(data)));

      await service.createTransaction('payme-1', Date.now(), 150000000, { order_id: ORDER_ID });

      expect(prisma.paymeTransaction.update).toHaveBeenCalledWith({
        where: { id: 'old' },
        data: expect.objectContaining({ state: 'CANCELLED', reason: 4 }),
      });
      expect(prisma.paymeTransaction.create).toHaveBeenCalled();
    });

    it('rejects a request older than 12 hours with -31008', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(null);
      orderPayment.findOpenOrder.mockResolvedValue(order());
      await expectPaymeError(
        service.createTransaction('payme-1', Date.now() - PAYME_TRANSACTION_TIMEOUT_MS - 1000, 150000000, { order_id: ORDER_ID }),
        PaymeErrorCode.CANNOT_PERFORM,
      );
    });

    it('rejects a missing id with -32600', async () => {
      await expectPaymeError(service.createTransaction(undefined, Date.now(), 1, {}), PaymeErrorCode.INVALID_REQUEST);
    });
  });

  describe('performTransaction', () => {
    it('marks the order paid (which enrolls the student) and notifies them', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction());
      prisma.paymeTransaction.updateMany.mockResolvedValue({ count: 1 });
      orderPayment.markPaid.mockResolvedValue(settled);

      const result = await service.performTransaction('payme-1');

      expect(result).toEqual(expect.objectContaining({ transaction: 'tx-local', state: 2 }));
      expect(orderPayment.markPaid).toHaveBeenCalledWith(prisma, ORDER_ID, 'payme');
      expect(orderPayment.notifyPaid).toHaveBeenCalledWith(settled);
    });

    it('cancels the transaction when the order was paid another way meanwhile', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction());
      prisma.paymeTransaction.updateMany.mockResolvedValue({ count: 1 });
      prisma.paymeTransaction.update.mockResolvedValue(transaction({ state: 'CANCELLED' }));
      orderPayment.markPaid.mockResolvedValue(null);

      await expectPaymeError(service.performTransaction('payme-1'), PaymeErrorCode.CANNOT_PERFORM);
      expect(prisma.paymeTransaction.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ state: 'CANCELLED', reason: 3 }) }),
      );
      expect(orderPayment.notifyPaid).not.toHaveBeenCalled();
    });

    it('returns the stored result when already performed', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction({ state: 'PERFORMED', perform_time: BigInt(123) }));
      await expect(service.performTransaction('payme-1')).resolves.toEqual({ transaction: 'tx-local', perform_time: 123, state: 2 });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('cancels an expired transaction and answers -31008', async () => {
      const old = BigInt(Date.now() - PAYME_TRANSACTION_TIMEOUT_MS - 1000);
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction({ create_time: old }));
      prisma.paymeTransaction.update.mockResolvedValue(transaction({ state: 'CANCELLED' }));
      await expectPaymeError(service.performTransaction('payme-1'), PaymeErrorCode.CANNOT_PERFORM);
      expect(prisma.paymeTransaction.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ state: 'CANCELLED', reason: 4 }) }),
      );
    });

    it('rejects a cancelled transaction with -31008 and an unknown one with -31003', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction({ state: 'CANCELLED' }));
      await expectPaymeError(service.performTransaction('payme-1'), PaymeErrorCode.CANNOT_PERFORM);
      prisma.paymeTransaction.findUnique.mockResolvedValue(null);
      await expectPaymeError(service.performTransaction('payme-x'), PaymeErrorCode.TRANSACTION_NOT_FOUND);
    });
  });

  describe('cancelTransaction', () => {
    it('cancels a created transaction without touching the order', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction());
      prisma.paymeTransaction.update.mockResolvedValue(transaction({ state: 'CANCELLED', cancel_time: BigInt(5) }));

      await expect(service.cancelTransaction('payme-1', 3)).resolves.toEqual({ transaction: 'tx-local', cancel_time: 5, state: -1 });
      expect(orderPayment.markRefunded).not.toHaveBeenCalled();
    });

    it('refunds a performed transaction through the order bookkeeping and notifies the student', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction({ state: 'PERFORMED' }));
      prisma.paymeTransaction.update.mockResolvedValue(transaction({ state: 'CANCELLED_AFTER_PERFORM', cancel_time: BigInt(9) }));
      orderPayment.markRefunded.mockResolvedValue(settled);

      await expect(service.cancelTransaction('payme-1', 5)).resolves.toEqual({ transaction: 'tx-local', cancel_time: 9, state: -2 });
      expect(orderPayment.markRefunded).toHaveBeenCalledWith(prisma, ORDER_ID);
      expect(orderPayment.notifyRefunded).toHaveBeenCalledWith(settled);
    });

    it('is idempotent for an already cancelled transaction', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction({ state: 'CANCELLED', cancel_time: BigInt(7) }));
      await expect(service.cancelTransaction('payme-1', 3)).resolves.toEqual({ transaction: 'tx-local', cancel_time: 7, state: -1 });
      expect(prisma.paymeTransaction.update).not.toHaveBeenCalled();
    });
  });

  describe('checkTransaction', () => {
    it('returns the state with zeros for missing times', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(transaction({ create_time: BigInt(10) }));
      await expect(service.checkTransaction('payme-1')).resolves.toEqual({
        create_time: 10,
        perform_time: 0,
        cancel_time: 0,
        transaction: 'tx-local',
        state: 1,
        reason: null,
      });
    });

    it('rejects an unknown transaction with -31003', async () => {
      prisma.paymeTransaction.findUnique.mockResolvedValue(null);
      await expectPaymeError(service.checkTransaction('nope'), PaymeErrorCode.TRANSACTION_NOT_FOUND);
    });
  });

  describe('getStatement', () => {
    it('lists transactions of the period in tiyin with the account', async () => {
      prisma.paymeTransaction.findMany.mockResolvedValue([transaction({ time: BigInt(1), create_time: BigInt(2) })]);
      const result = await service.getStatement(0, 10);
      expect(result.transactions).toEqual([
        expect.objectContaining({ id: 'payme-1', time: 1, amount: 150000000, account: { order_id: ORDER_ID }, state: 1 }),
      ]);
    });

    it('rejects a missing period with -32600', async () => {
      await expectPaymeError(service.getStatement(undefined, 10), PaymeErrorCode.INVALID_REQUEST);
    });
  });
});
