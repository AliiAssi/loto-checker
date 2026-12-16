import { app } from './app';
import type { Bindings } from './core/env';
import { handleScheduled } from './presentation/scheduled/results.cron';

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    await handleScheduled(controller, env);
  },
} satisfies ExportedHandler<Bindings>;
