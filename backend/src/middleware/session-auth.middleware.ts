import { createMiddleware } from 'hono/factory';
import { ForbiddenError } from '../application/exceptions';
import type { AppEnv } from '../presentation/app-env';

/** Requires `Authorization: Bearer <session token>`; sets c.var.auth. */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  c.set('auth', await c.var.container.resolve('authService').authenticate(token, new Date()));
  await next();
});

/** Requires the signed-in user to have the admin role (from ADMIN_EMAILS). */
export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (c.var.auth?.user.role !== 'admin') throw new ForbiddenError('not_admin', 'Admins only');
  await next();
});
