import { Hono } from 'hono';
import { ValidationError } from '../../application/exceptions';
import { requireUser } from '../../middleware/session-auth.middleware';
import { type AppEnv, authOf } from '../app-env';
import { confirmTicketSchema, imageBodySchema, ticketListQuerySchema } from '../schemas/api.schema';
import { parseOrThrow } from '../validate';

/** POST /v1/scan and /v1/tickets: everything a customer does with tickets. Always their own tickets only. */
export const ticketsController = new Hono<AppEnv>()
  .use('*', requireUser)
  /** POST /v1/scan: { imageBase64, mimeType } → { kind: "ticket", ticket } | { kind: "retake", message, tips } */
  .post('/scan', async (c) => {
    const container = c.var.container;
    const image = parseOrThrow(imageBodySchema, await c.req.json().catch(() => null));
    const max = container.resolve('config').vision.maxImageBase64Chars;
    if (image.imageBase64.length > max) throw new ValidationError(`image too large (max ${max} base64 characters)`);
    const outcome = await container
      .resolve('scanService')
      .scan(authOf(c).user, { base64: image.imageBase64, mimeType: image.mimeType }, new Date());
    return c.json(outcome, outcome.kind === 'ticket' ? 201 : 200);
  })
  /** GET /v1/tickets?limit=20&before=<createdAt>: history, newest first. */
  .get('/tickets', async (c) => {
    const { limit, before } = parseOrThrow(ticketListQuerySchema, c.req.query());
    const tickets = await c.var.container.resolve('ticketService').list(authOf(c).user, limit, before);
    return c.json({ tickets, nextBefore: tickets.length === limit ? tickets.at(-1)?.createdAt : null });
  })
  .get('/tickets/:id', async (c) => {
    return c.json({ ticket: await c.var.container.resolve('ticketService').get(authOf(c).user, c.req.param('id')) });
  })
  /** POST /v1/tickets/:id/confirm: the numbers as the customer checked or corrected them. */
  .post('/tickets/:id/confirm', async (c) => {
    const input = parseOrThrow(confirmTicketSchema, await c.req.json().catch(() => null));
    const ticket = await c.var.container
      .resolve('ticketService')
      .confirm(authOf(c).user, c.req.param('id'), input, new Date());
    return c.json({ ticket });
  })
  .delete('/tickets/:id', async (c) => {
    await c.var.container.resolve('ticketService').delete(authOf(c).user, c.req.param('id'));
    return c.json({ ok: true });
  });
