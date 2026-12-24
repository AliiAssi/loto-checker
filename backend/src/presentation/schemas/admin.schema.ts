import { z } from 'zod';
import { LOTO } from '../../domain/constants';
import { DRAW_CHECK_OUTCOMES } from '../../enums/draw-check-outcome';
import { DRAW_OUTLOOKS } from '../../enums/draw-outlook';

/** POST /admin/backfill?from=2470&to=2475 */
export const backfillQuerySchema = z.object({
  from: z.coerce.number().int().positive(),
  to: z.coerce.number().int().positive(),
});

/** POST /admin/repair-zeed-prizes?from=2470&to=2475&apply=true */
export const zeedPrizeRepairQuerySchema = backfillQuerySchema.extend({ apply: z.stringbool().default(false) });

/** POST /automation/pick: numbers for the next draw, from predictor/pick.py */
export const pickBodySchema = z.object({
  drawNumber: z.number().int().positive(),
  main: z
    .array(z.number().int().min(LOTO.MIN_NUMBER).max(LOTO.MAX_NUMBER))
    .length(LOTO.DRAWN_MAIN)
    .refine((numbers) => new Set(numbers).size === numbers.length, 'numbers must be different')
    .transform((numbers) => [...numbers].sort((a, b) => a - b)),
  priceLbp: z.number().int().positive(),
  outlook: z
    .object({
      level: z.enum(DRAW_OUTLOOKS),
      paysBack: z.number().int().positive(),
      jackpotLbp: z.number().int().positive(),
      goodFromLbp: z.number().int().positive(),
    })
    .optional(),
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
