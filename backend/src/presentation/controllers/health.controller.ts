import { Hono } from 'hono';
import type { AppEnv } from '../app-env';

/** GET /health: resolving config here also proves the Worker's settings are valid. */
export const healthController = new Hono<AppEnv>().get('/', (c) => {
  const config = c.var.container.resolve('config');
  return c.json({ ok: true, service: 'ticket-checker-api', version: config.appVersion });
});
