import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN_EMAIL, ADMIN_TOKEN, type ApiHarness, SCAN_BODY, createApiHarness } from '../helpers/api';
import { createTestD1, type TestD1 } from '../helpers/d1';

let d1: TestD1;
let api: ApiHarness;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(async () => {
  await d1.reset();
  api = await createApiHarness(d1);
});

const json = async (res: Response) => (await res.json()) as Record<string, any>;

describe('Google sign-in', () => {
  it('creates the account on first sign-in, and the session token works', async () => {
    const res = await api.call('/v1/auth/google', {
      method: 'POST',
      json: { idToken: await api.google.token(), platform: 'android', acceptedPrivacy: true },
    });
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body).toMatchObject({
      isNewUser: true,
      user: { email: 'customer@example.com', name: 'Abu Ali', role: 'customer', status: 'active', notify: true },
    });
    expect(body.token).toMatch(/^[\w-]{43}$/);

    const me = await api.call('/v1/me', { token: body.token });
    expect(me.status).toBe(200);
    expect(await json(me)).toMatchObject({ user: { email: 'customer@example.com' }, scansToday: 0, scanLimitPerDay: 30 });
  });

  it('only the token\'s hash is stored', async () => {
    const { token } = await api.signIn();
    const rows = await d1.db.prepare('SELECT token_hash FROM sessions').all<{ token_hash: string }>();
    expect(rows.results[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows.results[0]?.token_hash).not.toBe(token);
  });

  it('a new account must accept the privacy notice first', async () => {
    const res = await api.call('/v1/auth/google', {
      method: 'POST',
      json: { idToken: await api.google.token(), platform: 'web' },
    });
    expect(res.status).toBe(400);
  });

  it('signing in again finds the same account (by Google id), on another device too', async () => {
    const first = await api.signIn();
    const second = await api.signIn({}, { platform: 'web', acceptedPrivacy: false });
    expect(second.user.id).toBe(first.user.id);
    expect((await json(await api.call('/v1/me', { token: first.token }))).user.id).toBe(first.user.id);
  });

  it('ADMIN_EMAILS gives the admin role', async () => {
    const { user } = await api.signIn({ sub: '200', email: ADMIN_EMAIL });
    expect(user.role).toBe('admin');
  });

  it('rejects a forged or foreign token', async () => {
    const res = await api.call('/v1/auth/google', {
      method: 'POST',
      json: { idToken: await api.google.token({ aud: 'other-app' }), platform: 'android', acceptedPrivacy: true },
    });
    expect(res.status).toBe(401);
    expect(await json(res)).toMatchObject({ error: { code: 'invalid_google_token', messageAr: 'لازم تسجّل الدخول من جديد' } });
  });

  it('says so clearly when Google sign-in is not configured', async () => {
    api.env = { ...api.env, GOOGLE_CLIENT_IDS: '' };
    const res = await api.call('/v1/auth/google', {
      method: 'POST',
      json: { idToken: await api.google.token(), platform: 'android', acceptedPrivacy: true },
    });
    expect(res.status).toBe(503);
    expect(await json(res)).toMatchObject({ error: { code: 'auth_not_configured' } });
  });
});

describe('sessions', () => {
  it('no token or a wrong token is 401', async () => {
    expect((await api.call('/v1/me')).status).toBe(401);
    expect((await api.call('/v1/me', { token: 'nope' })).status).toBe(401);
  });

  it('signing out ends that session only', async () => {
    const phone = await api.signIn();
    const web = await api.signIn({}, { platform: 'web' });
    expect((await api.call('/v1/auth/logout', { method: 'POST', token: phone.token })).status).toBe(200);
    expect((await api.call('/v1/me', { token: phone.token })).status).toBe(401);
    expect((await api.call('/v1/me', { token: web.token })).status).toBe(200);
  });
});

describe('account', () => {
  it('updates the name and the notifications switch', async () => {
    const { token } = await api.signIn();
    const res = await api.call('/v1/me', { method: 'PATCH', token, json: { name: '  بابا  ', notify: false } });
    expect(await json(res)).toMatchObject({ user: { name: 'بابا', notify: false } });
    expect((await api.call('/v1/me', { method: 'PATCH', token, json: {} })).status).toBe(400);
  });

  it('saves an Expo push token for this device, and only accepts Expo tokens', async () => {
    const { token } = await api.signIn();
    expect((await api.call('/v1/push-token', { method: 'POST', token, json: { pushToken: 'ExponentPushToken[abc123]' } })).status).toBe(200);
    expect((await api.call('/v1/push-token', { method: 'POST', token, json: { pushToken: 'hello' } })).status).toBe(400);
    const row = await d1.db.prepare('SELECT push_token FROM sessions').first<{ push_token: string }>();
    expect(row?.push_token).toBe('ExponentPushToken[abc123]');
  });

  it('the same phone signing in again moves its push token to the new session', async () => {
    const old = await api.signIn();
    await api.call('/v1/push-token', { method: 'POST', token: old.token, json: { pushToken: 'ExponentPushToken[phone]' } });
    const fresh = await api.signIn();
    await api.call('/v1/push-token', { method: 'POST', token: fresh.token, json: { pushToken: 'ExponentPushToken[phone]' } });
    const rows = await d1.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE push_token = 'ExponentPushToken[phone]'").first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });
});

describe('sign-up approval and blocking', () => {
  it('with SIGNUP_MODE=approval, new customers wait for the admin', async () => {
    api.env = { ...api.env, SIGNUP_MODE: 'approval' };
    const customer = await api.signIn();
    expect(customer.user.status).toBe('pending');
    const scan = await api.call('/v1/scan', { method: 'POST', token: customer.token, body: SCAN_BODY });
    expect(scan.status).toBe(403);
    expect(await json(scan)).toMatchObject({ error: { code: 'account_pending', messageAr: 'حسابك ناطر موافقة المسؤول.' } });

    const admin = await api.signIn({ sub: '200', email: ADMIN_EMAIL });
    expect(admin.user.status).toBe('active'); // the admin is never pending
    await api.call(`/v1/admin/users/${customer.user.id}/status`, { method: 'POST', token: admin.token, json: { status: 'active' } });
    expect((await api.call('/v1/scan', { method: 'POST', token: customer.token, body: SCAN_BODY })).status).toBe(201);
  });

  it('a blocked customer is signed out everywhere and cannot sign in again', async () => {
    const customer = await api.signIn();
    const admin = await api.signIn({ sub: '200', email: ADMIN_EMAIL });
    await api.call(`/v1/admin/users/${customer.user.id}/status`, { method: 'POST', token: admin.token, json: { status: 'blocked' } });
    expect((await api.call('/v1/me', { token: customer.token })).status).toBe(401);
    const again = await api.call('/v1/auth/google', {
      method: 'POST',
      json: { idToken: await api.google.token(), platform: 'android', acceptedPrivacy: true },
    });
    expect(again.status).toBe(403);
    expect(await json(again)).toMatchObject({ error: { code: 'account_blocked' } });
  });
});

describe('local development login', () => {
  const devLogin = () =>
    api.call('/admin/dev/session', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      json: { email: 'dev@example.com' },
    });

  it('is off unless ALLOW_DEV_LOGIN=true', async () => {
    expect((await devLogin()).status).toBe(403);
  });

  it('when on (and with the admin token) gives a working session', async () => {
    api.env = { ...api.env, ALLOW_DEV_LOGIN: 'true' };
    const res = await devLogin();
    expect(res.status).toBe(200);
    const { token } = await json(res);
    expect((await api.call('/v1/me', { token })).status).toBe(200);
  });
});

describe('CORS for the web app', () => {
  const preflight = (origin: string) =>
    api.call('/v1/me', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    });

  it('allows the configured origins only', async () => {
    expect((await preflight('http://localhost:5173')).headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect((await preflight('https://evil.example.com')).headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
