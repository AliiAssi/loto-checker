import { createMiddleware } from 'hono/factory';
import { AppError } from '../application/exceptions';
import type { AppEnv } from '../presentation/app-env';

/** Compares in constant time, so response timing doesn't reveal how much of a guess was right. */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

/** /admin needs `Authorization: Bearer <ADMIN_TOKEN>`. With no token configured, /admin is closed. */
export const adminTokenMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const expected = c.var.container.resolve('config').adminToken;
  if (!expected) throw new AppError('admin_disabled', 'Admin access is not configured', 403);
  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!safeEqual(token, expected)) throw new AppError('unauthorized', 'Invalid admin token', 401);
  await next();
});
