import { describe, expect, it } from 'vitest';
import { choose, combinations } from '../../../src/domain/combinatorics';
import {
  applySystemPayout,
  assertValidDraw,
  bestTier,
  countWinningCombinations,
  emptyTierCounts,
  matchLine,
  priceTierCounts,
} from '../../../src/domain/match';
import type { TierCounts } from '../../../src/domain/types';
import { DRAW_2473 } from '../../helpers/draws';

const DRAW = DRAW_2473.numbers; // main 4 11 20 21 22 30, bonus 32
const PRIZES = DRAW_2473.lotoPrizes;

/** Ground truth: score every 6-number combination of the line one by one. */
function bruteForce(line: readonly number[], main: readonly number[], bonus: number): TierCounts {
  const counts = emptyTierCounts();
  const mainSet = new Set(main);
  for (const combo of combinations(line, 6)) {
    const hits = combo.filter((n) => mainSet.has(n)).length;
    const hasBonus = combo.includes(bonus);
    if (hits === 6) counts.T1++;
    else if (hits === 5 && hasBonus) counts.T2++;
    else if (hits === 5) counts.T3++;
    else if (hits === 4) counts.T4++;
    else if (hits === 3) counts.T5++;
  }
  return counts;
}

/** A line of k numbers holding m main numbers and (optionally) the bonus. */
function buildLine(k: number, m: number, withBonus: boolean): number[] {
  const others = Array.from({ length: 42 }, (_, i) => i + 1).filter(
    (n) => !DRAW.main.includes(n) && n !== DRAW.bonus,
  );
  const line = [...DRAW.main.slice(0, m), ...(withBonus ? [DRAW.bonus] : [])];
  return [...line, ...others.slice(0, k - line.length)];
}

const counts = (t1: number, t2: number, t3: number, t4: number, t5: number): TierCounts => ({
  T1: t1,
  T2: t2,
  T3: t3,
  T4: t4,
  T5: t5,
});

describe('combinatorics', () => {
  it.each([
    [6, 6, 1],
    [7, 6, 7],
    [10, 6, 210],
    [6, 3, 20],
    [4, 2, 6],
    [5, 0, 1],
    [3, 4, 0],
    [0, 0, 1],
  ])('C(%i, %i) = %i', (n, k, expected) => {
    expect(choose(n, k)).toBe(expected);
  });

  it('rejects non-integers', () => {
    expect(() => choose(2.5, 1)).toThrow(RangeError);
  });

  it('enumerates every combination exactly once', () => {
    const all = [...combinations([1, 2, 3, 4, 5], 3)];
    expect(all).toHaveLength(10);
    expect(new Set(all.map((c) => c.join(','))).size).toBe(10);
    expect(all[0]).toEqual([1, 2, 3]);
    expect(all.at(-1)).toEqual([3, 4, 5]);
  });
});

describe('countWinningCombinations (k = line size, m = main matched, B = bonus in line)', () => {
  // Hand-computed from the system-line formulas in src/domain/match.ts.
  it.each([
    // k, m, B, T1..T5
    [6, 6, false, counts(1, 0, 0, 0, 0)],
    [6, 5, true, counts(0, 1, 0, 0, 0)],
    [6, 5, false, counts(0, 0, 1, 0, 0)],
    [6, 4, false, counts(0, 0, 0, 1, 0)],
    [6, 4, true, counts(0, 0, 0, 1, 0)], // the bonus only matters for 5 numbers
    [6, 3, true, counts(0, 0, 0, 0, 1)],
    [6, 2, true, counts(0, 0, 0, 0, 0)],
    [6, 0, false, counts(0, 0, 0, 0, 0)],
    [7, 6, true, counts(1, 6, 0, 0, 0)],
    [7, 6, false, counts(1, 0, 6, 0, 0)],
    [7, 5, true, counts(0, 1, 1, 5, 0)],
    [7, 3, false, counts(0, 0, 0, 0, 4)],
    [8, 4, false, counts(0, 0, 0, 6, 16)],
    [9, 5, false, counts(0, 0, 4, 30, 40)],
    [10, 6, true, counts(1, 6, 18, 90, 80)],
    [10, 3, true, counts(0, 0, 0, 0, 35)],
  ])('k=%i m=%i bonus=%s', (k, m, b, expected) => {
    expect(countWinningCombinations(k, m, b)).toEqual(expected);
  });

  it('agrees with brute-force enumeration for every possible line shape (k = 6…10)', () => {
    let shapes = 0;
    for (let k = 6; k <= 10; k++) {
      for (let m = 0; m <= Math.min(k, 6); m++) {
        for (const withBonus of [false, true]) {
          if (withBonus && k - m < 1) continue;
          const line = buildLine(k, m, withBonus);
          expect(line).toHaveLength(k);
          expect(countWinningCombinations(k, m, withBonus), `k=${k} m=${m} B=${withBonus}`).toEqual(
            bruteForce(line, DRAW.main, DRAW.bonus),
          );
          shapes++;
        }
      }
    }
    // 5 line sizes × 7 values of m × with/without bonus, minus the impossible k=6, m=6 + bonus.
    expect(shapes).toBe(69);
  });

  it('agrees with brute force on 2,000 random lines', () => {
    let seed = 2475;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    for (let i = 0; i < 2000; i++) {
      const k = 6 + Math.floor(random() * 5);
      const pool = Array.from({ length: 42 }, (_, j) => j + 1);
      const line: number[] = [];
      while (line.length < k) line.push(pool.splice(Math.floor(random() * pool.length), 1)[0] as number);
      expect(matchLine(line, DRAW, PRIZES, 'all_combinations').tierCounts).toEqual(
        bruteForce(line, DRAW.main, DRAW.bonus),
      );
    }
  });

  it('a full 10-number line holding all 6 + bonus wins 195 of its 210 combinations', () => {
    const c = countWinningCombinations(10, 6, true);
    expect(c.T1 + c.T2 + c.T3 + c.T4 + c.T5).toBe(195);
    expect(choose(10, 6)).toBe(210);
  });

  it.each([
    [5, 3, false],
    [11, 3, false],
    [6, 7, false],
    [6, 6, true],
    [6, -1, false],
  ])('rejects impossible shapes k=%i m=%i bonus=%s', (k, m, b) => {
    expect(() => countWinningCombinations(k, m, b)).toThrow();
  });
});

describe('system payout option', () => {
  it('all_combinations keeps every combination', () => {
    expect(applySystemPayout(counts(1, 6, 18, 90, 80), 'all_combinations')).toEqual(counts(1, 6, 18, 90, 80));
  });

  it('best_combination_only keeps just the best tier once', () => {
    expect(applySystemPayout(counts(0, 0, 4, 30, 40), 'best_combination_only')).toEqual(counts(0, 0, 1, 0, 0));
    expect(applySystemPayout(counts(0, 0, 0, 0, 0), 'best_combination_only')).toEqual(counts(0, 0, 0, 0, 0));
  });

  it('bestTier picks the highest tier won', () => {
    expect(bestTier(counts(0, 0, 4, 30, 40))).toBe('T3');
    expect(bestTier(counts(0, 0, 0, 0, 0))).toBeNull();
  });
});

describe('matchLine', () => {
  it('sorts the line, lists matched numbers and flags the bonus', () => {
    const r = matchLine([32, 22, 21, 20, 11, 4], DRAW, PRIZES, 'all_combinations');
    expect(r.numbers).toEqual([4, 11, 20, 21, 22, 32]);
    expect(r.matchedMain).toEqual([4, 11, 20, 21, 22]);
    expect(r.bonusMatched).toBe(true);
    expect(r.bestTier).toBe('T2');
    expect(r.amountLbp).toBe(6_540_688_000);
    expect(r.amountKnown).toBe(true);
  });

  it('a losing line has no tier and amount 0', () => {
    const r = matchLine([1, 2, 3, 4, 11, 40], DRAW, PRIZES, 'all_combinations');
    expect(r.matchedMain).toEqual([4, 11]);
    expect(r.bestTier).toBeNull();
    expect(r.amountLbp).toBe(0);
    expect(r.amountKnown).toBe(true);
  });

  it.each([
    [[1, 2, 3, 4, 5]],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
    [[0, 2, 3, 4, 5, 6]],
    [[1, 2, 3, 4, 5, 43]],
    [[1, 2, 3, 4, 5, 5]],
    [[1, 2, 3, 4, 5, 6.5]],
  ])('rejects an invalid line %j', (line) => {
    expect(() => matchLine(line, DRAW, PRIZES, 'all_combinations')).toThrow(/line/);
  });
});

describe('assertValidDraw', () => {
  it('accepts a real draw', () => {
    expect(() => assertValidDraw(DRAW)).not.toThrow();
  });
  it.each([
    [{ main: [4, 11, 20, 21, 22], bonus: 32 }],
    [{ main: [4, 11, 20, 21, 22, 22], bonus: 32 }],
    [{ main: [4, 11, 20, 21, 22, 30], bonus: 30 }],
    [{ main: [4, 11, 20, 21, 22, 30], bonus: 43 }],
  ])('rejects %j', (draw) => {
    expect(() => assertValidDraw(draw)).toThrow(/draw|bonus/);
  });
});

describe('priceTierCounts', () => {
  it('multiplies each tier count by its per-winner amount', () => {
    expect(priceTierCounts(counts(0, 0, 4, 30, 40), PRIZES)).toEqual({
      amountLbp: 4 * 105_777_000 + 30 * 2_244_605 + 40 * 400_000,
      amountKnown: true,
    });
  });

  it('marks the amount unknown when a won tier has no amount (never shows 0 for a win)', () => {
    const r = priceTierCounts(counts(1, 6, 0, 0, 0), PRIZES); // T1 had no winner in 2473
    expect(r.amountKnown).toBe(false);
    expect(r.amountLbp).toBe(6 * 6_540_688_000);
  });
});
