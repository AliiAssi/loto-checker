import { PRIZE_TIERS } from '../enums/prize-tier';
import { DomainError } from './errors';
import { assertValidDraw, emptyTierCounts, matchLine } from './match';
import type { DrawResult, RulesConfig, TicketDrawResult } from './types';
import { assertValidZeed, checkZeed } from './zeed';

export interface TicketPlay {
  lines: readonly (readonly number[])[];
  /** null when the ticket has no Zeed section. */
  zeed: string | null;
}

/** Check every line and the Zeed number of a ticket against one published draw. */
export function checkTicket(ticket: TicketPlay, draw: DrawResult, rules: RulesConfig): TicketDrawResult {
  if (ticket.lines.length === 0) {
    throw new DomainError('no_lines', 'a ticket needs at least one line');
  }
  assertValidDraw(draw.numbers);
  assertValidZeed(draw.numbers.zeed, 'the drawn Zeed');

  const lines = ticket.lines.map((line) =>
    matchLine(line, draw.numbers, draw.lotoPrizes, rules.systemPayout),
  );

  const tierCounts = emptyTierCounts();
  for (const line of lines) {
    for (const tier of PRIZE_TIERS) tierCounts[tier] += line.tierCounts[tier];
  }
  const lotoAmountLbp = lines.reduce((sum, line) => sum + line.amountLbp, 0);
  const lotoKnown = lines.every((line) => line.amountKnown);

  const zeed =
    ticket.zeed === null
      ? null
      : checkZeed(ticket.zeed, draw.numbers.zeed, draw.zeedPrizes, rules.zeedCumulative);

  const won = lines.some((line) => line.bestTier !== null) || (zeed?.tiersPaid.length ?? 0) > 0;

  return {
    drawNumber: draw.drawNumber,
    lines,
    tierCounts,
    lotoAmountLbp,
    zeed,
    won,
    totalLbp: lotoAmountLbp + (zeed?.amountLbp ?? 0),
    totalKnown: lotoKnown && (zeed?.amountKnown ?? true),
  };
}
