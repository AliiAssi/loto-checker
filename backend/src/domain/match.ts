import { PRIZE_TIERS, type PrizeTier } from '../enums/prize-tier';
import type { SystemPayout } from '../enums/system-payout';
import { choose } from './combinatorics';
import { LOTO } from './constants';
import { DomainError } from './errors';
import type { DrawNumbers, LineResult, LotoPrizes, TierCounts } from './types';

export function emptyTierCounts(): TierCounts {
  return { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0 };
}

/**
 * Winning 6-number combinations inside a line of k numbers, treating a 7–10 number
 * "system" line as every 6-number combination it contains.
 *
 * k = numbers in the line, m = how many of them are among the 6 main numbers,
 * B = 1 if the bonus number is in the line. For k = 6 this is plain matching.
 *   T1 = C(m,6)
 *   T2 = C(m,5)·B
 *   T3 = C(m,5)·(k−m−B)
 *   T4 = C(m,4)·C(k−m,2)
 *   T5 = C(m,3)·C(k−m,3)
 */
export function countWinningCombinations(
  lineSize: number,
  mainMatched: number,
  bonusInLine: boolean,
): TierCounts {
  const k = lineSize;
  const m = mainMatched;
  const b = bonusInLine ? 1 : 0;
  if (!Number.isInteger(k) || k < LOTO.LINE_MIN || k > LOTO.LINE_MAX) {
    throw new DomainError('invalid_line', `line size must be ${LOTO.LINE_MIN}–${LOTO.LINE_MAX}, got ${k}`);
  }
  if (!Number.isInteger(m) || m < 0 || m > Math.min(k, LOTO.DRAWN_MAIN)) {
    throw new DomainError('invalid_match', `matched main numbers must be 0–${Math.min(k, LOTO.DRAWN_MAIN)}, got ${m}`);
  }
  if (k - m - b < 0) {
    throw new DomainError('invalid_match', 'the bonus cannot be in a line already full of main numbers');
  }
  return {
    T1: choose(m, 6),
    T2: choose(m, 5) * b,
    T3: choose(m, 5) * (k - m - b),
    T4: choose(m, 4) * choose(k - m, 2),
    T5: choose(m, 3) * choose(k - m, 3),
  };
}

export function bestTier(counts: TierCounts): PrizeTier | null {
  return PRIZE_TIERS.find((t) => counts[t] > 0) ?? null;
}

export function applySystemPayout(counts: TierCounts, payout: SystemPayout): TierCounts {
  if (payout === 'all_combinations') return { ...counts };
  const best = bestTier(counts);
  const only = emptyTierCounts();
  if (best) only[best] = 1;
  return only;
}

function isLotoNumber(n: number): boolean {
  return Number.isInteger(n) && n >= LOTO.MIN_NUMBER && n <= LOTO.MAX_NUMBER;
}

export function assertValidLine(numbers: readonly number[]): void {
  if (numbers.length < LOTO.LINE_MIN || numbers.length > LOTO.LINE_MAX) {
    throw new DomainError('invalid_line', `a line needs ${LOTO.LINE_MIN}–${LOTO.LINE_MAX} numbers, got ${numbers.length}`);
  }
  if (!numbers.every(isLotoNumber)) {
    throw new DomainError('invalid_line', `line numbers must be ${LOTO.MIN_NUMBER}–${LOTO.MAX_NUMBER}`);
  }
  if (new Set(numbers).size !== numbers.length) {
    throw new DomainError('invalid_line', 'a line cannot repeat a number');
  }
}

export function assertValidDraw(draw: Pick<DrawNumbers, 'main' | 'bonus'>): void {
  const { main, bonus } = draw;
  if (main.length !== LOTO.DRAWN_MAIN || !main.every(isLotoNumber) || new Set(main).size !== main.length) {
    throw new DomainError('invalid_draw', 'a draw needs 6 different main numbers from 1–42');
  }
  if (!isLotoNumber(bonus) || main.includes(bonus)) {
    throw new DomainError('invalid_draw', 'the bonus must be 1–42 and not one of the main numbers');
  }
}

/** Amount for some winning combinations. amountKnown is false if a won tier has no amount. */
export function priceTierCounts(
  counts: TierCounts,
  prizes: LotoPrizes,
): { amountLbp: number; amountKnown: boolean } {
  let amountLbp = 0;
  let amountKnown = true;
  for (const tier of PRIZE_TIERS) {
    const count = counts[tier];
    if (count === 0) continue;
    const perWinner = prizes[tier].amountLbp;
    if (perWinner === null || perWinner <= 0) {
      amountKnown = false;
      continue;
    }
    amountLbp += count * perWinner;
  }
  return { amountLbp, amountKnown };
}

/** Match one line against a draw. The draw itself must already be valid. */
export function matchLine(
  numbers: readonly number[],
  draw: Pick<DrawNumbers, 'main' | 'bonus'>,
  prizes: LotoPrizes,
  payout: SystemPayout,
): LineResult {
  assertValidLine(numbers);
  const sorted = [...numbers].sort((a, b) => a - b);
  const mainSet = new Set(draw.main);
  const matchedMain = sorted.filter((n) => mainSet.has(n));
  const bonusMatched = sorted.includes(draw.bonus);
  const raw = countWinningCombinations(sorted.length, matchedMain.length, bonusMatched);
  const tierCounts = applySystemPayout(raw, payout);
  const { amountLbp, amountKnown } = priceTierCounts(tierCounts, prizes);
  return {
    numbers: sorted,
    matchedMain,
    bonusMatched,
    tierCounts,
    bestTier: bestTier(tierCounts),
    amountLbp,
    amountKnown,
  };
}
