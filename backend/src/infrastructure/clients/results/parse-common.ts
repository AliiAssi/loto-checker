import { DomainError } from '../../../domain/errors';
import { assertValidDraw } from '../../../domain/match';
import type { LotoPrizes, PrizeAmount, SmallZeedPrizes } from '../../../domain/types';
import type { PrizeTier } from '../../../enums/prize-tier';
import { PRIZE_TIERS } from '../../../enums/prize-tier';

/** Why a set of balls can't be a real draw, or null if it can. */
export function ballsProblem(main: number[], bonus: number | undefined): string | null {
  if (main.length !== 6) return `found ${main.length} main balls`;
  if (bonus === undefined) return 'no bonus ball';
  try {
    assertValidDraw({ main, bonus });
    return null;
  } catch (err) {
    return err instanceof DomainError ? err.message : String(err);
  }
}

/** Per-winner amount: a tier nobody won has no amount (the sites print "0"). */
export function prizeAmount(amountLbp: number, winners: number): PrizeAmount {
  return { amountLbp: winners > 0 ? amountLbp : null, winners };
}

/** All five tiers, or null if any is missing. */
export function completePrizes(found: Partial<Record<PrizeTier, PrizeAmount>>): LotoPrizes | null {
  const out: Partial<LotoPrizes> = {};
  for (const tier of PRIZE_TIERS) {
    const prize = found[tier];
    if (!prize) return null;
    out[tier] = prize;
  }
  return out as LotoPrizes;
}

/**
 * The 4/3/2-digit Zeed prizes, or null unless all three are there and get smaller: sites print
 * "0" until they have them. The amounts themselves change from draw to draw, so none is assumed.
 */
export function smallZeedPrizes(
  four: number | null | undefined,
  three: number | null | undefined,
  two: number | null | undefined,
): SmallZeedPrizes | null {
  return four && three && two && four > three && three > two ? { 4: four, 3: three, 2: two } : null;
}

export function tierFromCounts(goodNumbers: number, withBonus: boolean): PrizeTier | null {
  switch (goodNumbers) {
    case 6:
      return 'T1';
    case 5:
      return withBonus ? 'T2' : 'T3';
    case 4:
      return 'T4';
    case 3:
      return 'T5';
    default:
      return null;
  }
}
