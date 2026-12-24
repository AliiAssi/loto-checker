import { createMiddleware } from 'hono/factory';
import { AppError } from '../application/exceptions';
import { IdTokenError } from '../infrastructure/clients_interfaces/identity-push.interface';
import type { AppEnv } from '../presentation/app-env';

/** /automation needs `Authorization: Bearer <token>`, with the token GitHub signs for a run of our own workflow. */
export const githubRunMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const token = c.req.header('Authorization')?.replace(/^Bearer /, '') ?? '';
  try {
    await c.var.container.resolve('githubRunVerifier').verify(token, new Date());
  } catch (err) {
    if (err instanceof IdTokenError) throw new AppError('unauthorized', err.message, 401);
    throw err;
  }
  await next();
});
