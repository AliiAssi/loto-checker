import type { DrawResult, SmallZeedPrizes } from '../../src/domain/types';

// Known-good results (cross-checked on both results sites).
// T1 had no winner in either draw, so its per-winner amount is unknown (null).

// In 2026 the 4/3/2-digit Zeed prizes came at two levels, depending on the draw.
export const FULL_ZEED: SmallZeedPrizes = { 4: 20_000_000, 3: 1_600_000, 2: 160_000 };
export const HALF_ZEED: SmallZeedPrizes = { 4: 10_000_000, 3: 800_000, 2: 80_000 };

export const DRAW_2473: DrawResult = {
  drawNumber: 2473,
  drawDate: '2026-12-07',
  numbers: { main: [4, 11, 20, 21, 22, 30], bonus: 32, zeed: '67342' },
  lotoPrizes: {
    T1: { amountLbp: null, winners: 0 },
    T2: { amountLbp: 6_540_688_000, winners: 1 },
    T3: { amountLbp: 105_777_000, winners: 32 },
    T4: { amountLbp: 2_244_605, winners: 1_508 },
    T5: { amountLbp: 400_000, winners: 21_728 },
  },
  zeedPrizes: { 5: 542_828_423, ...HALF_ZEED },
};

export const DRAW_2474: DrawResult = {
  drawNumber: 2474,
  drawDate: '2026-12-10',
  numbers: { main: [1, 6, 7, 13, 37, 41], bonus: 31, zeed: '49225' },
  lotoPrizes: {
    T1: { amountLbp: null, winners: 0 },
    T2: { amountLbp: 7_485_516_500, winners: 1 },
    T3: { amountLbp: 154_171_174, winners: 23 },
    T4: { amountLbp: 2_678_200, winners: 1_324 },
    T5: { amountLbp: 400_000, winners: 21_178 },
  },
  zeedPrizes: { 5: 533_333_333, ...FULL_ZEED },
};

/** The draw as stored when its 4/3/2-digit Zeed prizes couldn't be read. */
export function withoutSmallZeed(draw: DrawResult): DrawResult {
  return { ...draw, zeedPrizes: { 5: draw.zeedPrizes[5], 4: null, 3: null, 2: null } };
}

/** The golden ticket photo (draw 2475), as printed: descending, with Zeed. */
export const GOLDEN_TICKET = {
  drawNumber: 2475,
  salesPoint: 2500,
  drawDate: '2026-12-14',
  saleDate: '2026-12-14',
  lines: [[40, 33, 26, 21, 13, 7]],
  zeed: '36679',
  flags: ['NON'],
};

/** A slice of the real 2026 draws index, including its irregular draws. */
export const CALENDAR_2026 = [
  { number: 2396, date: '2026-02-26' }, // then an 11-day gap
  { number: 2397, date: '2026-03-09' },
  { number: 2398, date: '2026-03-16' }, // a 7-day gap
  { number: 2403, date: '2026-04-02' },
  { number: 2404, date: '2026-04-07' }, // Tuesday
  { number: 2405, date: '2026-04-14' }, // Tuesday
  { number: 2406, date: '2026-04-16' },
  { number: 2473, date: '2026-12-07' },
  { number: 2474, date: '2026-12-10' },
];
