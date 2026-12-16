import type { DrawStatus } from '../enums/draw-status';
import type { Verdict } from '../enums/verdict';
import { DomainError } from './errors';

export interface VerdictInput {
  /** True once the models agreed on every field, or the customer confirmed the numbers. */
  ticketVerified: boolean;
  drawStatus: DrawStatus;
  /** null while the draw is pending. */
  won: boolean | null;
}

/**
 * The single place that decides what the result banner says. A plain "didn't win" needs
 * a draw confirmed by both sources AND verified ticket numbers, because a wrong
 * "didn't win" could make someone throw away a winning ticket.
 */
export function verdictFor({ ticketVerified, drawStatus, won }: VerdictInput): Verdict {
  if (!ticketVerified) return 'needs_confirm';
  if (drawStatus === 'pending') return 'waiting';
  if (won === null) {
    throw new DomainError('missing_result', `a ${drawStatus} draw needs a checked result`);
  }
  if (drawStatus === 'single_source') return won ? 'won_unconfirmed' : 'unconfirmed';
  return won ? 'won' : 'not_won';
}
