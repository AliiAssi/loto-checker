import type { DrawResult, TicketDrawResult } from '../../domain/types';
import type { PrizeTier } from '../../enums/prize-tier';
import type { Verdict } from '../../enums/verdict';

export interface CheckTicketInput {
  /** The ticket's lines, as read or confirmed (any order). */
  lines: number[][];
  /** 5 digits, or null when the ticket has no Zeed. */
  zeed: string | null;
  /** True once the models agreed on every field, or the customer confirmed the numbers. */
  ticketVerified: boolean;
  drawNumber: number;
  /** Known or predicted Beirut date of the draw, for the "draw is on …" message. */
  drawDate: string | null;
  /** null while the draw is not published yet. */
  draw: { status: 'single_source' | 'confirmed'; result: DrawResult } | null;
}

export interface PrizeLineDisplay {
  tier: PrizeTier;
  /** e.g. "5 أرقام + الرقم الإضافي" */
  label: string;
  /** Winning combinations in this tier (more than 1 only for system lines). */
  count: number;
  /** e.g. "2,244,605 ل.ل.", or a "confirm at the sales point" text when unknown. */
  amount: string;
}

export interface ZeedDisplay {
  /** How many of the last digits to highlight: the ones that won (0 when Zeed didn't win). */
  wonDigits: number;
  /** e.g. "آخر رقمين" – "160,000 ل.ل."; one row per tier paid. */
  prizes: { label: string; amount: string }[];
}

export interface LineDisplay {
  /** Sorted ascending. */
  numbers: number[];
  /** Numbers to highlight as matched. */
  matched: number[];
  bonusMatched: boolean;
  prizes: PrizeLineDisplay[];
}

/** Display-ready Arabic text, so the apps don't need any game rules. */
export interface ResultDisplay {
  banner: string;
  lines: LineDisplay[];
  /** e.g. "زيد: آخر 3 أرقام ✓"; null when the ticket has no Zeed or there's no result yet. */
  zeed: string | null;
  /** The same Zeed result in parts; null when `zeed` is null. */
  zeedResult: ZeedDisplay | null;
  /** Total won in LBP, or the "confirm at the sales point" text; null when nothing was won. */
  total: string | null;
  totalUsdApprox: string | null;
  winningNumbers: { main: number[]; bonus: number; zeed: string } | null;
  /** When the ticket won: roughly when the prize must be claimed by (marked unconfirmed). */
  claimDeadline: string | null;
  footer: string;
}

export interface CheckTicketOutput {
  verdict: Verdict;
  /** null until the draw is published and the ticket is verified. */
  result: TicketDrawResult | null;
  display: ResultDisplay;
}
