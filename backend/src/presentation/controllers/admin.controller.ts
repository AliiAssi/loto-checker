import { Hono } from 'hono';
import { ValidationError } from '../../application/exceptions';
import { adminTokenMiddleware } from '../../middleware/admin-token.middleware';
import type { AppEnv } from '../app-env';
import {
  backfillQuerySchema,
  drawChecksQuerySchema,
  pickBodySchema,
  zeedPrizeRepairQuerySchema,
} from '../schemas/admin.schema';
import { devSessionSchema, imageBodySchema } from '../schemas/api.schema';
import { parseOrThrow } from '../validate';

/** Operator endpoints, protected by ADMIN_TOKEN (scripts, curl). The admin dashboard uses /v1/admin instead. */
export const adminController = new Hono<AppEnv>()
  .use('*', adminTokenMiddleware)
  /** Fetch a range of past draws (at most BACKFILL_MAX_PER_REQUEST at a time). */
  .post('/backfill', async (c) => {
    const { from, to } = parseOrThrow(backfillQuerySchema, c.req.query());
    const outcomes = await c.var.container.resolve('resultsPollingService').backfill(from, to, new Date());
    return c.json({ outcomes });
  })
  /**
   * Read the Zeed prizes missing from a range of stored draws, and correct the ticket results that
   * used other amounts (same limit as a backfill). Without apply=true it only reports.
   */
  .post('/repair-zeed-prizes', async (c) => {
    const query = parseOrThrow(zeedPrizeRepairQuerySchema, c.req.query());
    return c.json(await c.var.container.resolve('zeedPrizeRepairService').repair(query));
  })
  /** Run the evening poll now. */
  .post('/poll', async (c) => {
    return c.json(await c.var.container.resolve('resultsPollingService').poll(new Date()));
  })
  /** Run the nightly maintenance now. */
  .post('/maintain', async (c) => {
    return c.json(await c.var.container.resolve('resultsPollingService').maintain(new Date()));
  })
  /** Push the predictor's numbers for the next draw to the admins' phones. */
  .post('/pick', async (c) => {
    const pick = parseOrThrow(pickBodySchema, await c.req.json().catch(() => null));
    return c.json(await c.var.container.resolve('pickService').notify(pick, new Date()));
  })
  /** Run the ticket-reading pipeline on one photo, without creating a ticket. */
  .post('/vision/read', async (c) => {
    const container = c.var.container;
    const body = parseOrThrow(imageBodySchema, await c.req.json().catch(() => null));
    const max = container.resolve('config').vision.maxImageBase64Chars;
    if (body.imageBase64.length > max) throw new ValidationError(`image too large (max ${max} base64 characters)`);
    const result = await container
      .resolve('visionConsensusService')
      .read({ base64: body.imageBase64, mimeType: body.mimeType }, new Date());
    return c.json(result);
  })
  /** Local development only (ALLOW_DEV_LOGIN=true): a customer session without Google sign-in. */
  .post('/dev/session', async (c) => {
    const input = parseOrThrow(devSessionSchema, await c.req.json().catch(() => null));
    return c.json(await c.var.container.resolve('authService').devSignIn(input, new Date()));
  })
  /** Recent draw checks, optionally only some outcomes (e.g. ?outcome=conflict,source_error). */
  .get('/draw-checks', async (c) => {
    const { limit, outcome } = parseOrThrow(drawChecksQuerySchema, c.req.query());
    return c.json({ checks: await c.var.container.resolve('drawCheckRepository').recent(limit, outcome) });
  });
