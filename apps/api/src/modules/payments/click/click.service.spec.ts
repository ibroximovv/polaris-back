import { Test } from '@nestjs/testing';
import { PrismaService } from '../../../prisma/prisma.service';
import { OrderPaymentService } from '../order-payment.service';
import { CLICK_CONFIG, type ClickConfig } from './click.config';
import { ClickErrorCode, type ClickRequest, clickSignature } from './click.constants';
import { ClickService } from './click.service';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const SECRET = 'secret';

const signed = (fields: ClickRequest): ClickRequest => ({ ...fields, sign_string: clickSignature(fields, SECRET) });

const prepareRequest = (overrides: ClickRequest = {}): ClickRequest =>
  signed({
    click_trans_id: '123',
    service_id: '111',
    click_paydoc_id: '456',
    merchant_trans_id: ORDER_ID,
    amount: '1500000',
    action: '0',
    error: '0',
    error_note: 'Success',
    sign_time: '2026-12-09 10:00:00',
    ...overrides,
  });

const completeRequest = (overrides: ClickRequest = {}): ClickRequest =>
  signed({
    click_trans_id: '123',
    service_id: '111',
    click_paydoc_id: '456',
    merchant_trans_id: ORDER_ID,
    merchant_prepare_id: '7',
    amount: '1500000',
    action: '1',
    error: '0',
    error_note: 'Success',
    sign_time: '2026-12-09 10:01:00',
    ...overrides,
  });

const transaction = (overrides: object = {}) => ({
  id: 7,
  click_trans_id: BigInt(123),
  click_paydoc_id: BigInt(456),
  order_id: ORDER_ID,
  amount: 1500000,
  state: 'PREPARED',
  error: null,
  sign_time: '2026-12-09 10:00:00',
  ...overrides,
});

const settled = { id: ORDER_ID, user_id: 'u1', course_id: 'c1', plan_id: null, installment_number: null, course: { title: 'Kurs' }, plan: null };

describe('ClickService', () => {
  const prisma = {
    clickTransaction: { findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const orderPayment = {
    findOpenOrder: jest.fn(),
    payability: jest.fn(),
    markPaid: jest.fn(),
    notifyPaid: jest.fn(),
  };
  const config: ClickConfig = {
    serviceId: '111',
    merchantId: '222',
    secretKey: SECRET,
    merchantUserId: undefined,
    checkoutUrl: 'https://my.click.uz/services/pay',
    returnUrl: undefined,
  };
  let service: ClickService;

  beforeEach(async () => {
    jest.resetAllMocks();
    config.secretKey = SECRET;
    prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
    orderPayment.findOpenOrder.mockResolvedValue({ id: ORDER_ID, amount: 1500000, status: 'PENDING' });
    orderPayment.payability.mockResolvedValue('ok');
    const moduleRef = await Test.createTestingModule({
      providers: [
        ClickService,
        { provide: PrismaService, useValue: prisma },
        { provide: OrderPaymentService, useValue: orderPayment },
        { provide: CLICK_CONFIG, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(ClickService);
  });

  describe('prepare', () => {
    it('saves the transaction and answers with merchant_prepare_id', async () => {
      prisma.clickTransaction.findUnique.mockResolvedValue(null);
      prisma.clickTransaction.create.mockResolvedValue(transaction());

      await expect(service.prepare(prepareRequest())).resolves.toEqual({
        click_trans_id: 123,
        merchant_trans_id: ORDER_ID,
        merchant_prepare_id: 7,
        error: 0,
        error_note: 'Success',
      });
      expect(prisma.clickTransaction.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ click_trans_id: BigInt(123), order_id: ORDER_ID, amount: 1500000 }),
      });
    });

    it('answers a repeated Prepare with the same id', async () => {
      prisma.clickTransaction.findUnique.mockResolvedValue(transaction());
      await expect(service.prepare(prepareRequest())).resolves.toEqual(expect.objectContaining({ error: 0, merchant_prepare_id: 7 }));
      expect(prisma.clickTransaction.create).not.toHaveBeenCalled();
    });

    it.each([
      ['a wrong signature', { ...prepareRequest(), sign_string: 'bad' }, ClickErrorCode.SIGN_CHECK_FAILED],
      ['a foreign service', prepareRequest({ service_id: '999' }), ClickErrorCode.BAD_REQUEST],
      ['a wrong action', prepareRequest({ action: '1' }), ClickErrorCode.ACTION_NOT_FOUND],
      ['a missing field', { ...prepareRequest(), click_paydoc_id: undefined }, ClickErrorCode.BAD_REQUEST],
    ])('refuses %s', async (_label, request, code) => {
      await expect(service.prepare(request)).resolves.toEqual(expect.objectContaining({ error: code }));
    });

    it('refuses everything when not configured', async () => {
      config.secretKey = undefined;
      await expect(service.prepare(prepareRequest())).resolves.toEqual(expect.objectContaining({ error: ClickErrorCode.SIGN_CHECK_FAILED }));
    });

    it('checks the order: missing, paid, blocked, wrong amount', async () => {
      prisma.clickTransaction.findUnique.mockResolvedValue(null);
      orderPayment.findOpenOrder.mockResolvedValueOnce(null);
      await expect(service.prepare(prepareRequest())).resolves.toEqual(expect.objectContaining({ error: ClickErrorCode.ORDER_NOT_FOUND }));
      orderPayment.payability.mockResolvedValueOnce('paid');
      await expect(service.prepare(prepareRequest())).resolves.toEqual(expect.objectContaining({ error: ClickErrorCode.ALREADY_PAID }));
      orderPayment.payability.mockResolvedValueOnce('blocked');
      await expect(service.prepare(prepareRequest())).resolves.toEqual(expect.objectContaining({ error: ClickErrorCode.ORDER_NOT_FOUND }));
      await expect(service.prepare(prepareRequest({ amount: '100' }))).resolves.toEqual(
        expect.objectContaining({ error: ClickErrorCode.INCORRECT_AMOUNT }),
      );
      await expect(service.prepare(prepareRequest({ merchant_trans_id: 'nope' }))).resolves.toEqual(
        expect.objectContaining({ error: ClickErrorCode.ORDER_NOT_FOUND }),
      );
    });
  });

  describe('complete', () => {
    it('marks the order paid and answers with merchant_confirm_id', async () => {
      prisma.clickTransaction.findUnique.mockResolvedValue(transaction());
      prisma.clickTransaction.updateMany.mockResolvedValue({ count: 1 });
      orderPayment.markPaid.mockResolvedValue(settled);

      await expect(service.complete(completeRequest())).resolves.toEqual({
        click_trans_id: 123,
        merchant_trans_id: ORDER_ID,
        merchant_confirm_id: 7,
        error: 0,
        error_note: 'Success',
      });
      expect(orderPayment.markPaid).toHaveBeenCalledWith(prisma, ORDER_ID, 'click');
      expect(orderPayment.notifyPaid).toHaveBeenCalledWith(settled);
    });

    it('cancels the transaction when Click reports a failed payment', async () => {
      prisma.clickTransaction.findUnique.mockResolvedValue(transaction());
      await expect(service.complete(completeRequest({ error: '-5017' }))).resolves.toEqual(
        expect.objectContaining({ error: ClickErrorCode.TRANSACTION_CANCELLED }),
      );
      expect(prisma.clickTransaction.updateMany).toHaveBeenCalledWith({
        where: { id: 7, state: 'PREPARED' },
        data: expect.objectContaining({ state: 'CANCELLED', error: -5017 }),
      });
      expect(orderPayment.markPaid).not.toHaveBeenCalled();
    });

    it('refuses (so Click returns the money) when the order was paid another way', async () => {
      prisma.clickTransaction.findUnique.mockResolvedValue(transaction());
      prisma.clickTransaction.updateMany.mockResolvedValue({ count: 1 });
      orderPayment.markPaid.mockResolvedValue(null);
      await expect(service.complete(completeRequest())).resolves.toEqual(expect.objectContaining({ error: ClickErrorCode.ALREADY_PAID }));
      expect(orderPayment.notifyPaid).not.toHaveBeenCalled();
    });

    it('is idempotent and checks the prepared transaction', async () => {
      prisma.clickTransaction.findUnique.mockResolvedValue(transaction({ state: 'COMPLETED' }));
      await expect(service.complete(completeRequest())).resolves.toEqual(
        expect.objectContaining({ error: ClickErrorCode.ALREADY_PAID, merchant_confirm_id: 7 }),
      );
      prisma.clickTransaction.findUnique.mockResolvedValue(transaction({ state: 'CANCELLED' }));
      await expect(service.complete(completeRequest())).resolves.toEqual(
        expect.objectContaining({ error: ClickErrorCode.TRANSACTION_CANCELLED }),
      );
      prisma.clickTransaction.findUnique.mockResolvedValue(transaction({ click_trans_id: BigInt(999) }));
      await expect(service.complete(completeRequest())).resolves.toEqual(
        expect.objectContaining({ error: ClickErrorCode.TRANSACTION_NOT_FOUND }),
      );
      prisma.clickTransaction.findUnique.mockResolvedValue(transaction());
      await expect(service.complete(completeRequest({ amount: '1' }))).resolves.toEqual(
        expect.objectContaining({ error: ClickErrorCode.INCORRECT_AMOUNT }),
      );
      await expect(service.complete(completeRequest({ merchant_prepare_id: 'x' }))).resolves.toEqual(
        expect.objectContaining({ error: ClickErrorCode.TRANSACTION_NOT_FOUND }),
      );
    });
  });
});
