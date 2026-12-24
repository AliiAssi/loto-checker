import type { PrizeTier } from '../enums/prize-tier';
import type { ZeedTier } from '../enums/zeed-tier';
import type { SystemPayout } from '../enums/system-payout';

export type TierCounts = Record<PrizeTier, number>;

export interface DrawNumbers {
  /** The 6 main numbers. */
  main: readonly number[];
  /** The bonus ("complementary") number. */
  bonus: number;
  /** The 5-digit Zeed number, as a string to keep leading zeros. */
  zeed: string;
}

/** One prize row from the results page: amount per winner, and how many winners. */
export interface PrizeAmount {
  amountLbp: number | null;
  winners: number | null;
}

export type LotoPrizes = Record<PrizeTier, PrizeAmount>;

/**
 * Amount per winner for each Zeed tier, as read for this draw. The 4/3/2-digit prizes are not
 * the same for every draw, so an amount that wasn't read stays null: never fill one in.
 */
export type ZeedPrizes = Record<ZeedTier, number | null>;

/** The 4/3/2-digit prizes of one draw: read together, or not at all. */
export type SmallZeedPrizes = Record<Exclude<ZeedTier, 5>, number>;

export interface DrawResult {
  drawNumber: number;
  drawDate: string; // YYYY-MM-DD, Beirut date
  numbers: DrawNumbers;
  lotoPrizes: LotoPrizes;
  zeedPrizes: ZeedPrizes;
}

export interface RulesConfig {
  systemPayout: SystemPayout;
  zeedCumulative: boolean;
}

export interface LineResult {
  /** The line's numbers, sorted ascending. */
  numbers: number[];
  /** Matched main numbers, sorted ascending. */
  matchedMain: number[];
  bonusMatched: boolean;
  /** Winning 6-number combinations per tier (a plain 6-number line has at most one). */
  tierCounts: TierCounts;
  bestTier: PrizeTier | null;
  amountLbp: number;
  /** False when the line won but the results page had no amount for that tier. */
  amountKnown: boolean;
}

export interface ZeedResult {
  ticketZeed: string;
  drawnZeed: string;
  /** How many trailing digits match (0–5). */
  matchedDigits: number;
  tiersPaid: ZeedTier[];
  amountLbp: number;
  amountKnown: boolean;
}

export interface TicketDrawResult {
  drawNumber: number;
  lines: LineResult[];
  /** Sum over all lines. */
  tierCounts: TierCounts;
  lotoAmountLbp: number;
  /** null when the ticket didn't play Zeed. */
  zeed: ZeedResult | null;
  won: boolean;
  totalLbp: number;
  /** False when something was won but an amount is missing: the UI must not show a total then. */
  totalKnown: boolean;
}
