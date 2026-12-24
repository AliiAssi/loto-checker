import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ContainerFactory } from './core/providers';
import { containerMiddleware } from './middleware/container.middleware';
import { errorHandler } from './middleware/error-handler';
import type { AppEnv } from './presentation/app-env';
import { accountController } from './presentation/controllers/account.controller';
import { adminDashboardController } from './presentation/controllers/admin-dashboard.controller';
import { adminController } from './presentation/controllers/admin.controller';
import { automationController } from './presentation/controllers/automation.controller';
import { drawsController } from './presentation/controllers/draws.controller';
import { healthController } from './presentation/controllers/health.controller';
import { ticketsController } from './presentation/controllers/tickets.controller';

export interface AppOptions {
  /** Tests swap in a container with fake outside services. */
  makeContainer?: ContainerFactory;
}

export function createApp(options: AppOptions = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use('*', containerMiddleware(options.makeContainer));
  // The web app calls /v1 from the browser; the Android app doesn't need CORS.
  app.use('/v1/*', async (c, next) =>
    cors({
      origin: (origin) => (c.var.container.resolve('config').api.corsOrigins.includes(origin) ? origin : null),
      allowHeaders: ['Authorization', 'Content-Type'],
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      maxAge: 600,
    })(c, next),
  );

  app.route('/health', healthController);
  app.route('/v1/draws', drawsController);
  app.route('/v1/admin', adminDashboardController);
  app.route('/v1', accountController);
  app.route('/v1', ticketsController);
  app.route('/admin', adminController);
  app.route('/automation', automationController);

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));
  app.onError(errorHandler);
  return app;
}

export const app = createApp();
