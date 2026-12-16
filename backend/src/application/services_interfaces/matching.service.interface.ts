import type { CheckTicketInput, CheckTicketOutput } from '../dto/check-ticket.dto';

/** Checks a ticket against a draw and builds the Arabic result the apps show. */
export interface IMatchingService {
  check(input: CheckTicketInput): CheckTicketOutput;
}
