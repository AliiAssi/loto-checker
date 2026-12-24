import { Hono } from 'hono';
import { githubRunMiddleware } from '../../middleware/github-run.middleware';
import type { AppEnv } from '../app-env';
import { pickBodySchema } from '../schemas/admin.schema';
import { parseOrThrow } from '../validate';

/** What our GitHub workflow calls by itself (.github/workflows/suggestion.yml). */
export const automationController = new Hono<AppEnv>()
  .use('*', githubRunMiddleware)
  /** The predictor's numbers for the next draw: kept for the dashboard and a few accounts, and pushed to their phones. */
  .post('/pick', async (c) => {
    const pick = parseOrThrow(pickBodySchema, await c.req.json().catch(() => null));
    return c.json(await c.var.container.resolve('pickService').receive(pick, new Date()));
  });
