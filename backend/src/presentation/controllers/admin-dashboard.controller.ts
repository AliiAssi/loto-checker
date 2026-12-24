import { Hono } from 'hono';
import { requireAdmin, requireUser } from '../../middleware/session-auth.middleware';
import { type AppEnv, authOf } from '../app-env';
import {
  adminActivityQuerySchema,
  adminUserStatusSchema,
  adminUsersQuerySchema,
  adminWinsQuerySchema,
} from '../schemas/api.schema';
import { parseOrThrow } from '../validate';

/**
 * /v1/admin: the web admin dashboard (Google sign-in with the admin role).
 * Sign-ups and activity, wins, the predictor's picks, and problems needing help.
 */
export const adminDashboardController = new Hono<AppEnv>()
  .use('*', requireUser, requireAdmin)
  .get('/overview', async (c) => c.json(await c.var.container.resolve('adminService').overview(new Date())))
  .get('/users', async (c) => {
    const query = parseOrThrow(adminUsersQuerySchema, c.req.query());
    return c.json({ users: await c.var.container.resolve('adminService').users(query, new Date()) });
  })
  /** POST /v1/admin/users/:id/status: { status: "active" | "blocked" | "pending" } (approve = active). */
  .post('/users/:id/status', async (c) => {
    const { status } = parseOrThrow(adminUserStatusSchema, await c.req.json().catch(() => null));
    const user = await c.var.container
      .resolve('adminService')
      .setUserStatus(authOf(c).user, c.req.param('id'), status, new Date());
    return c.json({ user });
  })
  .get('/activity', async (c) => {
    const query = parseOrThrow(adminActivityQuerySchema, c.req.query());
    const entries = await c.var.container.resolve('activityService').list(query);
    return c.json({ activity: entries, nextBeforeId: entries.length === query.limit ? entries.at(-1)?.id : null });
  })
  .get('/wins', async (c) => {
    const { limit, draw } = parseOrThrow(adminWinsQuerySchema, c.req.query());
    const wins = await c.var.container
      .resolve('adminService')
      .wins({ limit, ...(draw !== undefined ? { drawNumber: draw } : {}) });
    return c.json({ wins });
  })
  .get('/picks', async (c) => c.json(await c.var.container.resolve('pickService').report(new Date())))
  .get('/problems', async (c) => c.json(await c.var.container.resolve('adminService').problems(new Date())));
