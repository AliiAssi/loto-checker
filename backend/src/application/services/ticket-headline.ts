import {
  AMOUNT_UNKNOWN_AR,
  MORE_DRAWS_AR,
  VERDICT_BADGE_AR,
  formatLbp,
  formatUsdApprox,
  headlineAr,
  wonDrawsAr,
} from '../../domain/display-ar';
import type { Verdict } from '../../enums/verdict';
import type { TicketResult } from '../../infrastructure/models/ticket.model';
import type { TicketHeadlineDto } from '../dto/api.dto';

/** What the headline needs from a result, whether stored or just computed. */
export type DrawOutcome = Pick<TicketResult, 'drawNumber' | 'verdict' | 'won' | 'totalLbp' | 'totalKnown'>;

export interface HeadlineInput {
  verified: boolean;
  /** Every draw the ticket covers. */
  draws: number[];
  results: DrawOutcome[];
  /** The date of a draw that isn't out yet, when known. */
  dateOf: (drawNumber: number) => string | null;
  usdRate: number;
}

/**
 * One answer for the whole ticket: any win first, then draws still to come, then results not
 * confirmed yet. "Didn't win" comes last, only when every draw is confirmed and none won,
 * because it could make someone throw the ticket away.
 */
export function ticketHeadline({ verified, draws, results, dateOf, usdRate }: HeadlineInput): TicketHeadlineDto {
  const plain = (verdict: Verdict, drawDate: string | null = null): TicketHeadlineDto => ({
    verdict,
    ...headlineAr(verdict, drawDate),
    label: VERDICT_BADGE_AR[verdict],
    amount: null,
    amountUsdApprox: null,
  });
  if (!verified) return plain('needs_confirm');

  const inRange = results.filter((r) => draws.includes(r.drawNumber));
  const pending = draws.filter((n) => !inRange.some((r) => r.drawNumber === n));

  const confirmedWins = inRange.filter((r) => r.verdict === 'won');
  const wins = confirmedWins.length > 0 ? confirmedWins : inRange.filter((r) => r.verdict === 'won_unconfirmed');
  if (wins.length > 0) {
    const verdict: Verdict = confirmedWins.length > 0 ? 'won' : 'won_unconfirmed';
    const known = wins.every((r) => r.totalKnown && r.totalLbp !== null);
    const totalLbp = wins.reduce((sum, r) => sum + (r.totalLbp ?? 0), 0);
    const base = plain(verdict);
    return {
      ...base,
      details: [
        ...base.details,
        ...(draws.length > 1 ? [wonDrawsAr(wins.length, draws.length)] : []),
        ...(pending.length > 0 ? [MORE_DRAWS_AR] : []),
      ],
      label: verdict === 'won' && known ? `${base.label} ${formatLbp(totalLbp)}` : base.label,
      amount: known ? formatLbp(totalLbp) : AMOUNT_UNKNOWN_AR,
      amountUsdApprox: known ? formatUsdApprox(totalLbp, usdRate) : null,
    };
  }
  const next = pending[0];
  if (next !== undefined || draws.length === 0) return plain('waiting', next === undefined ? null : dateOf(next));
  if (inRange.some((r) => r.verdict !== 'not_won')) return plain('unconfirmed');
  return plain('not_won');
}
