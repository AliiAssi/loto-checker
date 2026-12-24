import type { AppConfig } from '../../core/config';
import { checkTicket } from '../../domain/check-ticket';
import {
  AMOUNT_UNKNOWN_AR,
  SAFETY_FOOTER_AR,
  TIER_LABEL_AR,
  ZEED_TIER_LABEL_AR,
  bannerAr,
  claimDeadlineAr,
  formatLbp,
  formatUsdApprox,
  zeedLineAr,
} from '../../domain/display-ar';
import { addMonths } from '../../domain/schedule';
import type { TicketDrawResult } from '../../domain/types';
import { verdictFor } from '../../domain/verdict';
import type { DrawStatus } from '../../enums/draw-status';
import { PRIZE_TIERS } from '../../enums/prize-tier';
import type { Verdict } from '../../enums/verdict';
import type { CheckTicketInput, CheckTicketOutput, LineDisplay, ResultDisplay } from '../dto/check-ticket.dto';
import type { IMatchingService } from '../services_interfaces/matching.service.interface';

export class MatchingService implements IMatchingService {
  constructor(private readonly config: AppConfig) {}

  check(input: CheckTicketInput): CheckTicketOutput {
    const drawStatus: DrawStatus = input.draw?.status ?? 'pending';
    const result =
      input.ticketVerified && input.draw
        ? checkTicket({ lines: input.lines, zeed: input.zeed }, input.draw.result, this.config.rules)
        : null;
    const verdict = verdictFor({
      ticketVerified: input.ticketVerified,
      drawStatus,
      won: result ? result.won : null,
    });
    return { verdict, result, display: this.buildDisplay(verdict, input, result) };
  }

  /** Amounts are shown only when they were read for this draw; otherwise the text says they're unknown. */
  private buildDisplay(verdict: Verdict, input: CheckTicketInput, result: TicketDrawResult | null): ResultDisplay {
    const prizes = input.draw?.result.lotoPrizes;
    const zeedPrizes = input.draw?.result.zeedPrizes;
    const lines: LineDisplay[] = result
      ? result.lines.map((line) => ({
          numbers: line.numbers,
          matched: line.matchedMain,
          bonusMatched: line.bonusMatched,
          prizes: PRIZE_TIERS.filter((tier) => line.tierCounts[tier] > 0).map((tier) => {
            const count = line.tierCounts[tier];
            const perWinner = prizes?.[tier].amountLbp ?? null;
            return {
              tier,
              label: TIER_LABEL_AR[tier],
              count,
              amount: perWinner && perWinner > 0 ? formatLbp(count * perWinner) : AMOUNT_UNKNOWN_AR,
            };
          }),
        }))
      : input.lines.map((line) => ({
          numbers: [...line].sort((a, b) => a - b),
          matched: [],
          bonusMatched: false,
          prizes: [],
        }));

    const won = result?.won ?? false;
    const drawn = input.draw?.result.numbers;
    return {
      banner: bannerAr(verdict, input.drawDate),
      lines,
      zeed: result?.zeed ? zeedLineAr(result.zeed.tiersPaid[0] ?? null) : null,
      zeedResult: result?.zeed
        ? {
            wonDigits: result.zeed.tiersPaid[0] ?? 0,
            prizes: result.zeed.tiersPaid.map((tier) => {
              const amount = zeedPrizes?.[tier] ?? null;
              return { label: ZEED_TIER_LABEL_AR[tier], amount: amount && amount > 0 ? formatLbp(amount) : AMOUNT_UNKNOWN_AR };
            }),
          }
        : null,
      total: won && result ? (result.totalKnown ? formatLbp(result.totalLbp) : AMOUNT_UNKNOWN_AR) : null,
      totalUsdApprox:
        won && result?.totalKnown ? formatUsdApprox(result.totalLbp, this.config.usdRate) : null,
      winningNumbers: drawn ? { main: [...drawn.main], bonus: drawn.bonus, zeed: drawn.zeed } : null,
      claimDeadline:
        won && input.draw
          ? claimDeadlineAr(addMonths(input.draw.result.drawDate, this.config.api.claimDeadlineMonths))
          : null,
      footer: SAFETY_FOOTER_AR,
    };
  }
}
