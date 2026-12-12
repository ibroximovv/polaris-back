import { PAYME_TRANSACTION_TIMEOUT_MS, buildPaymeCheckoutUrl, isPaymeTransactionExpired, toSom, toTiyin } from './payme.constants';
import { buildCourseReceipt, receiptTotal } from './payme.receipt';

describe('payme helpers', () => {
  it('converts between so\'m and tiyin', () => {
    expect(toTiyin(1500000)).toBe(150000000);
    expect(toSom(150000000)).toBe(1500000);
  });

  it('builds the base64 GET checkout link', () => {
    const url = buildPaymeCheckoutUrl({
      merchantId: 'm1',
      accountField: 'order_id',
      orderId: 'o1',
      amountInSom: 500,
      lang: 'ru',
      checkoutUrl: 'https://checkout.test.paycom.uz/',
      returnUrl: 'https://site/back',
    });
    const [origin, encoded] = url.split('.uz/');
    expect(origin).toBe('https://checkout.test.paycom');
    expect(Buffer.from(encoded, 'base64').toString('utf-8')).toBe('m=m1;ac.order_id=o1;a=50000;l=ru;c=https://site/back?order_id=o1');
  });

  it('leaves the return page out when not set', () => {
    const url = buildPaymeCheckoutUrl({
      merchantId: 'm1',
      accountField: 'order_id',
      orderId: 'o1',
      amountInSom: 1,
      lang: 'uz',
      checkoutUrl: 'https://checkout.paycom.uz',
    });
    expect(Buffer.from(url.split('/').pop() ?? '', 'base64').toString('utf-8')).toBe('m=m1;ac.order_id=o1;a=100;l=uz');
  });

  it('expires transactions after 12 hours', () => {
    const now = 1_000_000_000_000;
    expect(isPaymeTransactionExpired(BigInt(now - PAYME_TRANSACTION_TIMEOUT_MS), now)).toBe(false);
    expect(isPaymeTransactionExpired(now - PAYME_TRANSACTION_TIMEOUT_MS - 1, now)).toBe(true);
  });

  it('builds a one-line receipt whose total equals the amount', () => {
    const detail = buildCourseReceipt('x'.repeat(200), 150000000, {
      ikpuCode: '1',
      packageCode: '2',
      vatPercent: 12,
      units: 1501,
    });
    expect(detail.items[0]).toEqual(
      expect.objectContaining({ price: 150000000, count: 1, vat_percent: 12, units: 1501, discount: 0 }),
    );
    expect(detail.items[0].title).toHaveLength(128);
    expect(receiptTotal(detail)).toBe(150000000);
  });
});
