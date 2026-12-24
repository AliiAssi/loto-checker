import { Hono } from 'hono';
import { requireUser } from '../../middleware/session-auth.middleware';
import { type AppEnv, authOf } from '../app-env';
import {
  googleSignInSchema,
  passwordSignInSchema,
  passwordSignUpSchema,
  pushTokenSchema,
  updateMeSchema,
} from '../schemas/api.schema';
import { parseOrThrow } from '../validate';

const body = async (c: { req: { json: () => Promise<unknown> } }) => c.req.json().catch(() => null);

/** Sign-in, sign-out and the customer's own account. */
export const accountController = new Hono<AppEnv>()
  /** GET /v1/auth/config: which sign-in options to show (Google button, email + password). */
  .get('/auth/config', (c) => c.json(c.var.container.resolve('authService').config()))
  /** POST /v1/auth/google: { idToken, platform, acceptedPrivacy } → { token, user, isNewUser } */
  .post('/auth/google', async (c) => {
    const input = parseOrThrow(googleSignInSchema, await body(c));
    return c.json(await c.var.container.resolve('authService').signInWithGoogle(input, new Date()));
  })
  /** POST /v1/auth/signup: { name, email, password, platform, acceptedPrivacy } → { token, user, isNewUser } */
  .post('/auth/signup', async (c) => {
    const input = parseOrThrow(passwordSignUpSchema, await body(c));
    return c.json(await c.var.container.resolve('authService').signUpWithPassword(input, new Date()), 201);
  })
  /** POST /v1/auth/login: { email, password, platform } → { token, user, isNewUser } */
  .post('/auth/login', async (c) => {
    const input = parseOrThrow(passwordSignInSchema, await body(c));
    return c.json(await c.var.container.resolve('authService').signInWithPassword(input, new Date()));
  })
  .post('/auth/logout', requireUser, async (c) => {
    await c.var.container.resolve('authService').signOut(authOf(c).session);
    return c.json({ ok: true });
  })
  .get('/me', requireUser, async (c) => {
    return c.json(await c.var.container.resolve('accountService').me(authOf(c).user, new Date()));
  })
  /** PATCH /v1/me: { name?, notify? } */
  .patch('/me', requireUser, async (c) => {
    const patch = parseOrThrow(updateMeSchema, await body(c));
    return c.json({ user: await c.var.container.resolve('accountService').update(authOf(c).user, patch) });
  })
  /** GET /v1/pick: the predictor's numbers, for the home page. null for accounts that do not get them. */
  .get('/pick', requireUser, async (c) => {
    return c.json({ pick: await c.var.container.resolve('pickService').forUser(authOf(c).user, new Date()) });
  })
  /** POST /v1/push-token: { pushToken: "ExponentPushToken[…]" | null } for this device. */
  .post('/push-token', requireUser, async (c) => {
    const { pushToken } = parseOrThrow(pushTokenSchema, await body(c));
    await c.var.container.resolve('accountService').setPushToken(authOf(c).session, pushToken);
    return c.json({ ok: true });
  });
