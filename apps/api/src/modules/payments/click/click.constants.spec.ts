import { createHash } from 'node:crypto';
import { buildClickCheckoutUrl, clickSignature, formatClickAmount, isClickSignValid } from './click.constants';

const md5 = (value: string): string => createHash('md5').update(value).digest('hex');

describe('click helpers', () => {
  const prepare = {
    click_trans_id: '123',
    service_id: '111',
    merchant_trans_id: 'o1',
    amount: '1500000',
    action: '0',
    sign_time: '2026-12-09 10:00:00',
  };

  it('signs Prepare without and Complete with merchant_prepare_id', () => {
    expect(clickSignature(prepare, 'secret')).toBe(md5('123111secreto115000000' + '2026-12-09 10:00:00'));
    const complete = { ...prepare, action: '1', merchant_prepare_id: '7' };
    expect(clickSignature(complete, 'secret')).toBe(md5('123111secreto1715000001' + '2026-12-09 10:00:00'));
  });

  it('checks sign_string case-insensitively and rejects a wrong one', () => {
    const sign = clickSignature(prepare, 'secret');
    expect(isClickSignValid({ ...prepare, sign_string: sign.toUpperCase() }, 'secret')).toBe(true);
    expect(isClickSignValid({ ...prepare, sign_string: sign }, 'other')).toBe(false);
    expect(isClickSignValid(prepare, 'secret')).toBe(false);
  });

  it('formats amounts', () => {
    expect(formatClickAmount(1500000)).toBe('1500000');
    expect(formatClickAmount(100.5)).toBe('100.50');
  });

  it('builds the checkout link with the order id in the return URL', () => {
    const url = new URL(
      buildClickCheckoutUrl({
        checkoutUrl: 'https://my.click.uz/services/pay',
        serviceId: '111',
        merchantId: '222',
        merchantUserId: '333',
        orderId: 'o1',
        amountInSom: 500,
        returnUrl: 'https://site.uz/result?x=1',
      }),
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      service_id: '111',
      merchant_id: '222',
      merchant_user_id: '333',
      amount: '500',
      transaction_param: 'o1',
      return_url: 'https://site.uz/result?x=1&order_id=o1',
    });
  });
});
