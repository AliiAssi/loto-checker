import type { TicketDrawResult } from '../../domain/types';
import type { TicketStatus } from '../../enums/ticket-status';
import type { Verdict } from '../../enums/verdict';
import type { StoredDrawStatus } from './draw.model';

export interface Ticket {
  id: string;
  userId: string;
  status: TicketStatus;
  verified: boolean;
  drawFrom: number | null;
  drawTo: number | null;
  drawDate: string | null;
  saleDate: string | null;
  zeed: string | null;
  salesPoint: number | null;
  serial: string | null;
  flags: string[];
  /** Sorted ascending; line order as printed. */
  lines: number[][];
  /** Fields to highlight on the confirm screen. */
  uncertainFields: string[];
  /** The reading and which models answered (never the image). */
  extraction: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface TicketResult {
  ticketId: string;
  drawNumber: number;
  drawStatus: StoredDrawStatus;
  verdict: Verdict;
  won: boolean;
  totalLbp: number | null;
  totalKnown: boolean;
  result: TicketDrawResult;
  checkedAt: string;
  notifiedAt: string | null;
  notifiedVerdict: Verdict | null;
}

/** A waiting ticket to check against a stored draw, with what its owner was already told about that draw. */
export type UncheckedTicket = Pick<Ticket, 'id' | 'userId' | 'zeed' | 'lines' | 'createdAt' | 'updatedAt'> &
  Pick<TicketResult, 'notifiedAt' | 'notifiedVerdict'>;

export interface TicketRow {
  id: string;
  user_id: string;
  status: TicketStatus;
  verified: number;
  draw_from: number | null;
  draw_to: number | null;
  draw_date: string | null;
  sale_date: string | null;
  zeed: string | null;
  sales_point: number | null;
  serial: string | null;
  flags_json: string;
  uncertain_json: string;
  extraction_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface TicketResultRow {
  ticket_id: string;
  draw_number: number;
  draw_status: StoredDrawStatus;
  verdict: Verdict;
  won: number;
  total_lbp: number | null;
  total_known: number;
  result_json: string;
  checked_at: string;
  notified_at: string | null;
  notified_verdict: Verdict | null;
}

export function toTicketResult(r: TicketResultRow): TicketResult {
  return {
    ticketId: r.ticket_id,
    drawNumber: r.draw_number,
    drawStatus: r.draw_status,
    verdict: r.verdict,
    won: r.won === 1,
    totalLbp: r.total_lbp,
    totalKnown: r.total_known === 1,
    result: JSON.parse(r.result_json),
    checkedAt: r.checked_at,
    notifiedAt: r.notified_at,
    notifiedVerdict: r.notified_verdict,
  };
}
