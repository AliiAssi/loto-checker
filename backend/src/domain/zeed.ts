import { ZEED_TIERS, type ZeedTier } from '../enums/zeed-tier';
import { ZEED_DIGITS } from './constants';
import { DomainError } from './errors';
import type { ZeedPrizes, ZeedResult } from './types';

const ZEED_PATTERN = new RegExp(`^\\d{${ZEED_DIGITS}}$`);

export function isValidZeed(value: string): boolean {
  return ZEED_PATTERN.test(value);
}

export function assertValidZeed(value: string, what: string): void {
  if (!isValidZeed(value)) {
    throw new DomainError('invalid_zeed', `${what} must be exactly ${ZEED_DIGITS} digits`);
  }
}

/** How many digits match, counting from the end (0–5). */
export function trailingDigitsMatched(ticket: string, drawn: string): number {
  let matched = 0;
  for (let i = 1; i <= Math.min(ticket.length, drawn.length); i++) {
    if (ticket[ticket.length - i] !== drawn[drawn.length - i]) break;
    matched++;
  }
  return matched;
}

/** Tiers paid for a match: only the highest by default, or every tier it reaches if cumulative. */
export function zeedTiersPaid(matchedDigits: number, cumulative: boolean): ZeedTier[] {
  const reached = ZEED_TIERS.filter((tier) => tier <= matchedDigits);
  return cumulative ? [...reached] : reached.slice(0, 1);
}

export function checkZeed(
  ticketZeed: string,
  drawnZeed: string,
  prizes: ZeedPrizes,
  cumulative: boolean,
): ZeedResult {
  assertValidZeed(ticketZeed, 'the ticket Zeed');
  assertValidZeed(drawnZeed, 'the drawn Zeed');
  const matchedDigits = trailingDigitsMatched(ticketZeed, drawnZeed);
  const tiersPaid = zeedTiersPaid(matchedDigits, cumulative);
  let amountLbp = 0;
  let amountKnown = true;
  for (const tier of tiersPaid) {
    const perWinner = prizes[tier];
    if (perWinner === null || perWinner <= 0) {
      amountKnown = false;
      continue;
    }
    amountLbp += perWinner;
  }
  return { ticketZeed, drawnZeed, matchedDigits, tiersPaid, amountLbp, amountKnown };
}
