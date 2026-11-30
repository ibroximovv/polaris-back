import { createVerify, generateKeyPairSync } from 'node:crypto';
import { buildServiceAccountJwt, FcmPushSender } from './fcm.push-sender';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const config = { projectId: 'demo', clientEmail: 'push@demo.iam.gserviceaccount.com', privateKey };

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('FcmPushSender', () => {
  it('signs a verifiable service-account JWT', () => {
    const jwt = buildServiceAccountJwt(config, 1_700_000_000);
    const [header, claims, signature] = jwt.split('.');
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${header}.${claims}`);
    expect(verifier.verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({
      iss: config.clientEmail,
      exp: 1_700_003_600,
    });
  });

  it('gets a token once and reports unregistered devices', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValueOnce(json(200, { access_token: 'at', expires_in: 3600 }))
      .mockResolvedValueOnce(json(200, { name: 'm1' }))
      .mockResolvedValueOnce(json(404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }))
      .mockResolvedValueOnce(json(200, { name: 'm2' }));
    const sender = new FcmPushSender(config, fetchFn);

    const first = await sender.send(['good', 'gone'], { title: 'T', body: 'B', data: { id: '1' } });
    expect(first.invalidTokens).toEqual(['gone']);
    await sender.send(['good'], { title: 'T', body: 'B' });

    expect(fetchFn.mock.calls.filter(([url]) => String(url).includes('oauth2'))).toHaveLength(1);
    const [url, init] = fetchFn.mock.calls[1];
    expect(url).toBe('https://fcm.googleapis.com/v1/projects/demo/messages:send');
    expect(init.headers.Authorization).toBe('Bearer at');
    expect(JSON.parse(init.body).message).toMatchObject({ token: 'good', data: { id: '1' } });
  });

  it('fails when auth fails', async () => {
    const fetchFn = jest.fn().mockResolvedValue(json(401, { error: 'invalid_grant' }));
    await expect(new FcmPushSender(config, fetchFn).send(['t'], { title: 'T', body: 'B' })).rejects.toThrow(/auth failed/);
  });
});
