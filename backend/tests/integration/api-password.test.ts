import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pbkdf2PasswordHasher } from '../../src/application/services/password-hasher';
import { ADMIN_EMAIL, type ApiHarness, createApiHarness } from '../helpers/api';
import { createTestD1, type TestD1 } from '../helpers/d1';

const PEPPER = 'test-pepper-0123456789abcdef0123456789abcdef';

let d1: TestD1;
let api: ApiHarness;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(async () => {
  await d1.reset();
  api = await createApiHarness(d1, { PASSWORD_PEPPER: PEPPER, PASSWORD_HASH_ITERATIONS: '1000' });
});

const json = async (res: Response) => (await res.json()) as Record<string, any>;
const signUp = (body: Record<string, unknown> = {}) =>
  api.call('/v1/auth/signup', {
    method: 'POST',
    json: { name: 'Abu Ali', email: 'Dad@Example.com', password: 'loto-2475!', acceptedPrivacy: true, ...body },
  });
const logIn = (password = 'loto-2475!', email = 'dad@example.com') =>
  api.call('/v1/auth/login', { method: 'POST', json: { email, password } });

describe('password hasher', () => {
  const hasher = new Pbkdf2PasswordHasher({ pepper: PEPPER, iterations: 1000 });

  it('hashes with salt and pepper and verifies', async () => {
    const a = await hasher.hash('secret-pass');
    const b = await hasher.hash('secret-pass');
    expect(a).toMatch(/^pbkdf2-sha256\$1000\$[\w+/=]+\$[\w+/=]+$/);
    expect(a).not.toBe(b);
    expect(await hasher.verify('secret-pass', a)).toEqual({ ok: true, needsRehash: false });
    expect((await hasher.verify('wrong', a)).ok).toBe(false);
  });

  it('a different pepper cannot verify (a stolen database alone is not enough)', async () => {
    const stored = await hasher.hash('secret-pass');
    const other = new Pbkdf2PasswordHasher({ pepper: `${PEPPER}x`, iterations: 1000 });
    expect((await other.verify('secret-pass', stored)).ok).toBe(false);
  });

  it('asks for a rehash when the iteration setting was raised', async () => {
    const stored = await hasher.hash('secret-pass');
    const stronger = new Pbkdf2PasswordHasher({ pepper: PEPPER, iterations: 2000 });
    expect(await stronger.verify('secret-pass', stored)).toEqual({ ok: true, needsRehash: true });
  });
});

describe('email + password accounts', () => {
  it('auth config tells the web app what to show', async () => {
    expect(await json(await api.call('/v1/auth/config'))).toEqual({
      googleClientId: 'web-client-id.apps.googleusercontent.com',
      passwordSignIn: true,
      signupMode: 'open',
      passwordMinLength: 8,
    });
  });

  it('sign up gives a working session; the email is stored lower-case and unverified', async () => {
    const res = await signUp();
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.user).toMatchObject({
      email: 'dad@example.com',
      emailVerified: false,
      role: 'customer',
      signInMethods: ['password'],
    });
    expect((await api.call('/v1/me', { token: body.token })).status).toBe(200);
  });

  it('refuses a short password, a missing privacy acceptance and a duplicate email', async () => {
    expect((await signUp({ password: 'short' })).status).toBe(400);
    expect((await signUp({ acceptedPrivacy: false })).status).toBe(400);
    await signUp();
    const dup = await signUp();
    expect(dup.status).toBe(409);
    expect(await json(dup)).toMatchObject({ error: { code: 'email_taken', messageAr: 'في حساب بهالإيميل. سجّل دخول.' } });
  });

  it('logs in with the right password only, with one generic message', async () => {
    await signUp();
    expect((await logIn()).status).toBe(200);
    for (const res of [await logIn('wrong-password'), await logIn('x', 'nobody@example.com')]) {
      expect(res.status).toBe(401);
      expect(await json(res)).toMatchObject({ error: { code: 'invalid_credentials', messageAr: 'الإيميل أو كلمة السر غلط.' } });
    }
  });

  it('locks the email after 10 wrong passwords', async () => {
    await signUp();
    for (let i = 0; i < 10; i++) await logIn('wrong-password');
    const locked = await logIn();
    expect(locked.status).toBe(429);
    expect(await json(locked)).toMatchObject({ error: { code: 'too_many_attempts' } });
  });

  it('an ADMIN_EMAILS address signed up with a password is NOT an admin', async () => {
    const res = await signUp({ email: ADMIN_EMAIL });
    expect((await json(res)).user.role).toBe('customer');
  });

  it('a Google sign-in with the same email takes over the account and removes the unverified password', async () => {
    const pw = await json(await signUp({ email: 'customer@example.com' }));
    const google = await api.signIn(); // fake Google: customer@example.com, verified
    expect(google.user.id).toBe(pw.user.id);
    expect(google.user).toMatchObject({ emailVerified: true, signInMethods: ['google'] });
    expect((await api.call('/v1/me', { token: pw.token })).status).toBe(401); // old password sessions ended
    expect((await logIn('loto-2475!', 'customer@example.com')).status).toBe(401);
  });

  it('password sign-in is off (503) without PASSWORD_PEPPER', async () => {
    api.env = { ...api.env, PASSWORD_PEPPER: undefined as unknown as string };
    delete (api.env as Record<string, unknown>).PASSWORD_PEPPER;
    const res = await signUp();
    expect(res.status).toBe(503);
    expect((await json(await api.call('/v1/auth/config'))).passwordSignIn).toBe(false);
  });
});
