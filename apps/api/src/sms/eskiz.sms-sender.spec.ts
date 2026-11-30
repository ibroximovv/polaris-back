import { EskizSmsSender, maskPhone } from './eskiz.sms-sender';
import { SmsDeliveryError } from './sms.types';

const config = { baseUrl: 'https://eskiz.test/api', email: 'me@example.com', password: 'secret', from: '4546' };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('EskizSmsSender', () => {
  it('logs in once and sends the SMS without "+"', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(json(200, { data: { token: 'tok' } }))
      .mockResolvedValueOnce(json(200, { id: '1', status: 'waiting' }))
      .mockResolvedValueOnce(json(200, { id: '2', status: 'waiting' }));
    const sender = new EskizSmsSender(config, fetchFn);

    await sender.send('+998901234567', 'code 123456');
    await sender.send('+998901234568', 'code 654321');

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(fetchFn.mock.calls[0][0]).toBe('https://eskiz.test/api/auth/login');
    const [url, init] = fetchFn.mock.calls[1];
    expect(url).toBe('https://eskiz.test/api/message/sms/send');
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' });
    const form = init.body as FormData;
    expect(form.get('mobile_phone')).toBe('998901234567');
    expect(form.get('message')).toBe('code 123456');
    expect(form.get('from')).toBe('4546');
  });

  it('logs in again when the token expired', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(json(200, { data: { token: 'old' } }))
      .mockResolvedValueOnce(json(401, { message: 'Expired' }))
      .mockResolvedValueOnce(json(200, { data: { token: 'new' } }))
      .mockResolvedValueOnce(json(200, { id: '1' }));
    await new EskizSmsSender(config, fetchFn).send('+998901234567', 'hi');
    expect(fetchFn.mock.calls[3][1].headers).toEqual({ Authorization: 'Bearer new' });
  });

  it('fails when Eskiz rejects the message', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(json(200, { data: { token: 'tok' } }))
      .mockResolvedValueOnce(json(400, { message: 'Template not approved' }));
    await expect(new EskizSmsSender(config, fetchFn).send('+998901234567', 'hi')).rejects.toThrow(
      /HTTP 400.*Template not approved/,
    );
  });

  it('fails when login fails or Eskiz is unreachable', async () => {
    const badLogin = jest.fn().mockResolvedValueOnce(json(401, { message: 'Wrong password' }));
    await expect(new EskizSmsSender(config, badLogin).send('+998901234567', 'hi')).rejects.toThrow(SmsDeliveryError);

    const offline = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(new EskizSmsSender(config, offline).send('+998901234567', 'hi')).rejects.toThrow(/unreachable/);
  });

  it('masks phone numbers for logs', () => {
    expect(maskPhone('+998901234567')).toBe('+99890*****67');
  });
});
