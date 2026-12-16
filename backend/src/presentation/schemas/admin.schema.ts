import { z } from 'zod';
import { DRAW_CHECK_OUTCOMES } from '../../enums/draw-check-outcome';

/** POST /admin/backfill?from=2470&to=2475 */
export const backfillQuerySchema = z.object({
  from: z.coerce.number().int().positive(),
  to: z.coerce.number().int().positive(),
});

/** GET /admin/draw-checks?limit=50&outcome=conflict,source_error */
export const drawChecksQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  outcome: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()) : undefined))
    .pipe(z.array(z.enum(DRAW_CHECK_OUTCOMES)).optional()),
});
