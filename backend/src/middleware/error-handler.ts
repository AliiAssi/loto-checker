import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { AppError } from '../application/exceptions';
import { ConfigError } from '../core/config';
import { createLogger } from '../core/logging';
import { DomainError } from '../domain/errors';
import type { AppEnv } from '../presentation/app-env';

/** Turns errors into `{ error: { code, message } }` JSON. Unexpected errors never leak details. */
export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  if (err instanceof AppError) {
    return c.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.messageAr ? { messageAr: err.messageAr } : {}),
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      err.status,
    );
  }
  if (err instanceof DomainError) {
    return c.json({ error: { code: err.code, message: err.message } }, 400);
  }
  if (err instanceof HTTPException) {
    return err.getResponse();
  }
  const logger = c.var.container?.has('logger') ? c.var.container.resolve('logger') : createLogger('api');
  if (err instanceof ConfigError) {
    logger.error('invalid configuration', { problems: err.problems });
    return c.json({ error: { code: 'config_error', message: 'Server configuration is invalid' } }, 500);
  }
  logger.error('unhandled error', { name: err.name, message: err.message, path: c.req.path });
  return c.json({ error: { code: 'internal_error', message: 'Something went wrong' } }, 500);
};
