import { Hono } from 'hono';
import { AppError } from '../../application/exceptions';
import type { AppEnv } from '../app-env';
import { toDrawResponse } from '../schemas/draw.schema';

/** Public draw results: GET /v1/draws/latest and GET /v1/draws/:number. */
export const drawsController = new Hono<AppEnv>()
  .get('/latest', async (c) => {
    const container = c.var.container;
    const draw = await container.resolve('drawRepository').latest();
    if (!draw) throw new AppError('no_draws', 'No draws stored yet', 404);
    return c.json({ draw: toDrawResponse(draw, container.resolve('config')) });
  })
  .get('/:number{[0-9]+}', async (c) => {
    const container = c.var.container;
    const drawNumber = Number(c.req.param('number'));
    const draw = await container.resolve('drawRepository').get(drawNumber);
    if (!draw) throw new AppError('draw_not_published', `Draw ${drawNumber} is not published yet`, 404);
    return c.json({ draw: toDrawResponse(draw, container.resolve('config')) });
  });
