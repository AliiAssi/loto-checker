/**
 * needs_confirm: the reading needs the customer to check the numbers.
 * waiting_draw: verified, waiting for (a confirmed result of) its draw(s).
 * checked: every draw on the ticket has a confirmed result.
 */
export const TICKET_STATUSES = ['needs_confirm', 'waiting_draw', 'checked', 'error'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
