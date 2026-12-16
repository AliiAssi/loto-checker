import { beforeAll, describe, expect, it } from 'vitest';
import { IdTokenError } from '../../../src/infrastructure/clients_interfaces/identity-push.interface';
import { ExpoPushClient } from '../../../src/infrastructure/clients/push/expo-push.client';
import { type FakeGoogle, WEB_CLIENT_ID, createFakeGoogle } from '../../helpers/google';

let google: FakeGoogle;
beforeAll(async () => {
  google = await createFakeGoogle();
});

const now = () => new Date();

describe('GoogleIdTokenVerifier (real RS256 signatures)', () => {
  it('accepts a valid token and returns who it is', async () => {
    const identity = await google.verifier().verify(await google.token({ email: 'Customer@Example.com' }), now());
    expect(identity).toEqual({
      sub: '100000000000000000001',
      email: 'customer@example.com',
      name: 'Abu Ali',
      picture: 'https://lh3.googleusercontent.com/a/photo',
    });
  });

  it('caches Google\'s keys', async () => {
    const verifier = google.verifier();
    const before = google.jwksFetches();
    await verifier.verify(await google.token(), now());
    await verifier.verify(await google.token(), now());
    expect(google.jwksFetches() - before).toBeLessThanOrEqual(1);
  });

  it.each([
    ['a token for another app', { aud: 'someone-else.apps.googleusercontent.com' }, 'token is for another app'],
    ['an expired token', { exp: Math.floor(Date.now() / 1000) - 3600 }, 'expired'],
    ['another issuer', { iss: 'https://evil.example.com' }, 'wrong issuer'],
    ['an unverified email', { email_verified: false }, 'email not verified'],
    ['no subject', { sub: '' }, 'no subject'],
  ])('rejects %s', async (_label, overrides, reason) => {
    await expect(google.verifier().verify(await google.token(overrides), now())).rejects.toThrow(reason);
  });

  it('rejects a token whose payload was changed after signing', async () => {
    const [head, , sig] = (await google.token()).split('.');
    const forged = Buffer.from(JSON.stringify(google.claims({ email: 'admin@example.com' }))).toString('base64url');
    await expect(google.verifier().verify(`${head}.${forged}.${sig}`, now())).rejects.toThrow('bad signature');
  });

  it('rejects an unknown key, garbage, and other algorithms', async () => {
    await expect(google.verifier().verify(await google.sign(google.claims(), 'unknown-kid'), now())).rejects.toThrow(
      'unknown signing key',
    );
    await expect(google.verifier().verify('not.a.token', now())).rejects.toBeInstanceOf(IdTokenError);
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{}').toString('base64url')}.`;
    await expect(google.verifier().verify(none, now())).rejects.toThrow('unexpected algorithm');
  });

  it('refuses everything when no client ID is configured', async () => {
    await expect(google.verifier([]).verify(await google.token(), now())).rejects.toThrow('no Google client IDs');
    expect(WEB_CLIENT_ID).toContain('apps.googleusercontent.com');
  });
});

describe('ExpoPushClient', () => {
  it('sends in batches of 100 and spots uninstalled apps', async () => {
    const batches: number[] = [];
    const client = new ExpoPushClient({
      timeoutMs: 1000,
      fetchImpl: (async (_url: string, init: RequestInit) => {
        const sent = JSON.parse(String(init.body)) as { to: string }[];
        batches.push(sent.length);
        return new Response(
          JSON.stringify({
            data: sent.map((m) =>
              m.to.endsWith('[gone]')
                ? { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } }
                : { status: 'ok', id: 'x' },
            ),
          }),
        );
      }) as unknown as typeof fetch,
    });
    const messages = Array.from({ length: 150 }, (_, i) => ({ to: i === 3 ? 'ExponentPushToken[gone]' : `ExponentPushToken[${i}]`, body: 'hi' }));
    const results = await client.send(messages);
    expect(batches).toEqual([100, 50]);
    expect(results.filter((r) => r.ok)).toHaveLength(149);
    expect(results[3]).toEqual({ to: 'ExponentPushToken[gone]', ok: false, error: 'DeviceNotRegistered', deviceGone: true });
  });

  it('a failed request marks its whole batch as failed (not gone)', async () => {
    const client = new ExpoPushClient({
      timeoutMs: 1000,
      fetchImpl: (async () => new Response('down', { status: 503 })) as unknown as typeof fetch,
    });
    expect(await client.send([{ to: 'ExponentPushToken[1]', body: 'hi' }])).toEqual([
      { to: 'ExponentPushToken[1]', ok: false, error: 'HTTP 503', deviceGone: false },
    ]);
  });
});
