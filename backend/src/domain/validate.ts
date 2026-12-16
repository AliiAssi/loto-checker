import { LOTO } from './constants';
import type { DrawCalendar } from './schedule';
import { isValidZeed } from './zeed';

export const ISSUE_CODES = [
  'no_lines',
  'not_integer',
  'out_of_range',
  'duplicate_number',
  'line_too_short',
  'line_too_long',
  'zeed_format',
  'missing',
  'draw_equals_sales_point',
  'draw_out_of_window',
  'draw_date_mismatch',
  'sold_after_draw',
  'draw_range_invalid',
  'unknown_flag',
] as const;
export type IssueCode = (typeof ISSUE_CODES)[number];

export interface ValidationIssue {
  /** Which field to highlight on the confirm screen, e.g. "lines[0][2]", "zeed", "draw_number". */
  field: string;
  code: IssueCode;
  detail?: string;
}

/** The fields read from a ticket photo (or corrected by the customer), after normalizing. */
export interface TicketFields {
  drawNumber: number | null;
  salesPoint: number | null;
  /** The draw date printed at the top of the ticket, e.g. "Lundi 14/12/26" → 2026-12-14. */
  drawDate: string | null;
  /** The sale date printed next to "Date". */
  saleDate: string | null;
  /** For tickets valid for several draws. */
  drawRange: { from: number; to: number } | null;
  lines: number[][];
  /** 5 digits, or null when the ticket has no Zeed. */
  zeed: string | null;
  /** Words printed after the serial, such as "NON". */
  flags: string[];
}

export interface ValidationContext {
  calendar: DrawCalendar;
  windowBehind: number;
  windowAhead: number;
  maxDrawsPerTicket: number;
  knownFlags: readonly string[];
}

export function validateLine(numbers: readonly number[], lineIndex: number): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const field = `lines[${lineIndex}]`;
  const seen = new Set<number>();
  numbers.forEach((n, j) => {
    const cell = `${field}[${j}]`;
    if (!Number.isInteger(n)) {
      issues.push({ field: cell, code: 'not_integer' });
      return;
    }
    if (n < LOTO.MIN_NUMBER || n > LOTO.MAX_NUMBER) issues.push({ field: cell, code: 'out_of_range' });
    if (seen.has(n)) issues.push({ field: cell, code: 'duplicate_number' });
    seen.add(n);
  });
  if (numbers.length < LOTO.LINE_MIN) issues.push({ field, code: 'line_too_short' });
  if (numbers.length > LOTO.LINE_MAX) issues.push({ field, code: 'line_too_long' });
  return issues;
}

/**
 * Deterministic checks on a ticket reading. Any issue sends the ticket to the confirm
 * screen with the listed fields highlighted.
 */
export function validateTicket(ticket: TicketFields, ctx: ValidationContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (ticket.lines.length === 0) issues.push({ field: 'lines', code: 'no_lines' });
  ticket.lines.forEach((line, i) => issues.push(...validateLine(line, i)));

  if (ticket.zeed !== null && !isValidZeed(ticket.zeed)) issues.push({ field: 'zeed', code: 'zeed_format' });

  if (ticket.drawNumber === null) {
    issues.push({ field: 'draw_number', code: 'missing' });
  } else {
    if (ticket.salesPoint !== null && ticket.drawNumber === ticket.salesPoint) {
      // The two 4-digit numbers sit side by side and are easy to swap.
      issues.push({ field: 'draw_number', code: 'draw_equals_sales_point' });
      issues.push({ field: 'sales_point', code: 'draw_equals_sales_point' });
    }

    const latest = ctx.calendar.latest();
    if (
      latest &&
      (ticket.drawNumber < latest.number - ctx.windowBehind || ticket.drawNumber > latest.number + ctx.windowAhead)
    ) {
      issues.push({
        field: 'draw_number',
        code: 'draw_out_of_window',
        detail: `latest known draw is ${latest.number}`,
      });
    }

    const expected = ctx.calendar.expectedDate(ticket.drawNumber);
    if (expected && ticket.drawDate !== null && ticket.drawDate !== expected.date) {
      issues.push({
        field: 'draw_date',
        code: 'draw_date_mismatch',
        detail: `draw ${ticket.drawNumber} is ${expected.predicted ? 'expected' : 'listed'} on ${expected.date}`,
      });
    }

    const drawDay = expected?.date ?? ticket.drawDate;
    if (drawDay && ticket.saleDate !== null && ticket.saleDate > drawDay) {
      issues.push({ field: 'sale_date', code: 'sold_after_draw', detail: `draw day ${drawDay}` });
    }
  }

  if (ticket.drawRange) {
    const { from, to } = ticket.drawRange;
    const bad =
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      to < from ||
      to - from + 1 > ctx.maxDrawsPerTicket ||
      (ticket.drawNumber !== null && from !== ticket.drawNumber);
    if (bad) issues.push({ field: 'draw_range', code: 'draw_range_invalid' });
  }

  const known = new Set(ctx.knownFlags.map((f) => f.trim().toUpperCase()));
  for (const flag of ticket.flags) {
    if (!known.has(flag.trim().toUpperCase())) {
      issues.push({ field: 'ticket_flags', code: 'unknown_flag', detail: flag });
    }
  }

  return issues;
}
