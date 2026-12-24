import type { Verdict } from '../../../enums/verdict';
import type { StoredDraw } from '../../models/draw.model';
import {
  type Ticket,
  type TicketResult,
  type TicketResultRow,
  type TicketRow,
  type UncheckedTicket,
  toTicketResult,
} from '../../models/ticket.model';
import type { ITicketRepository, ITicketResultRepository } from '../../repositories_interfaces/api.repository.interface';
import { IN_LIST, UNCHECKED_TICKETS } from './sql';

export class D1TicketRepository implements ITicketRepository {
  constructor(private readonly db: D1Database) {}

  private async linesOf(ticketIds: string[]): Promise<Map<string, number[][]>> {
    const { results } = await this.db
      .prepare(`SELECT ticket_id, idx, numbers_json FROM ticket_lines WHERE ticket_id ${IN_LIST} ORDER BY ticket_id, idx`)
      .bind(JSON.stringify(ticketIds))
      .all<{ ticket_id: string; idx: number; numbers_json: string }>();
    const lines = new Map<string, number[][]>();
    for (const l of results) lines.set(l.ticket_id, [...(lines.get(l.ticket_id) ?? []), JSON.parse(l.numbers_json)]);
    return lines;
  }

  private async withLines(rows: TicketRow[]): Promise<Ticket[]> {
    if (rows.length === 0) return [];
    const lines = await this.linesOf(rows.map((r) => r.id));
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      status: r.status,
      verified: r.verified === 1,
      drawFrom: r.draw_from,
      drawTo: r.draw_to,
      drawDate: r.draw_date,
      saleDate: r.sale_date,
      zeed: r.zeed,
      salesPoint: r.sales_point,
      serial: r.serial,
      flags: JSON.parse(r.flags_json),
      lines: lines.get(r.id) ?? [],
      uncertainFields: JSON.parse(r.uncertain_json),
      extraction: r.extraction_json ? JSON.parse(r.extraction_json) : null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  private lineStatements(ticket: Ticket): D1PreparedStatement[] {
    const insert = this.db.prepare('INSERT INTO ticket_lines (ticket_id, idx, numbers_json) VALUES (?, ?, ?)');
    return ticket.lines.map((line, idx) => insert.bind(ticket.id, idx, JSON.stringify(line)));
  }

  async create(t: Ticket): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO tickets (id, user_id, status, verified, draw_from, draw_to, draw_date, sale_date, zeed, sales_point,
                                serial, flags_json, uncertain_json, extraction_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          t.id, t.userId, t.status, t.verified ? 1 : 0, t.drawFrom, t.drawTo, t.drawDate, t.saleDate, t.zeed, t.salesPoint,
          t.serial, JSON.stringify(t.flags), JSON.stringify(t.uncertainFields),
          t.extraction === null ? null : JSON.stringify(t.extraction), t.createdAt, t.updatedAt,
        ),
      ...this.lineStatements(t),
    ]);
  }

  async get(id: string): Promise<Ticket | null> {
    const row = await this.db.prepare('SELECT * FROM tickets WHERE id = ?').bind(id).first<TicketRow>();
    return row ? ((await this.withLines([row]))[0] ?? null) : null;
  }

  async getForUser(id: string, userId: string): Promise<Ticket | null> {
    const row = await this.db.prepare('SELECT * FROM tickets WHERE id = ? AND user_id = ?').bind(id, userId).first<TicketRow>();
    return row ? ((await this.withLines([row]))[0] ?? null) : null;
  }

  async listForUser(userId: string, limit: number, before?: string): Promise<Ticket[]> {
    const { results } = await this.db
      .prepare(
        `SELECT * FROM tickets WHERE user_id = ? ${before ? 'AND created_at < ?' : ''}
         ORDER BY created_at DESC LIMIT ?`,
      )
      .bind(...(before ? [userId, before, limit] : [userId, limit]))
      .all<TicketRow>();
    return this.withLines(results);
  }

  async update(t: Ticket): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(
          `UPDATE tickets SET status = ?, verified = ?, draw_from = ?, draw_to = ?, draw_date = ?, sale_date = ?, zeed = ?,
                              sales_point = ?, serial = ?, flags_json = ?, uncertain_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .bind(
          t.status, t.verified ? 1 : 0, t.drawFrom, t.drawTo, t.drawDate, t.saleDate, t.zeed, t.salesPoint, t.serial,
          JSON.stringify(t.flags), JSON.stringify(t.uncertainFields), t.updatedAt, t.id,
        ),
      this.db.prepare('DELETE FROM ticket_lines WHERE ticket_id = ?').bind(t.id),
      ...this.lineStatements(t),
    ]);
  }

  async delete(id: string): Promise<void> {
    await this.db.batch([
      this.db.prepare('DELETE FROM ticket_results WHERE ticket_id = ?').bind(id),
      this.db.prepare('DELETE FROM ticket_lines WHERE ticket_id = ?').bind(id),
      this.db.prepare('DELETE FROM tickets WHERE id = ?').bind(id),
    ]);
  }

  async uncheckedForDraw(drawNumber: number, limit: number, after?: UncheckedTicket): Promise<UncheckedTicket[]> {
    const { results } = await this.db
      .prepare(
        `SELECT t.id, t.user_id, t.zeed, t.created_at, t.updated_at, r.notified_at, r.notified_verdict
         FROM ${UNCHECKED_TICKETS} AND d.draw_number = ? AND (t.created_at, t.id) > (?, ?)
         ORDER BY t.created_at, t.id LIMIT ?`,
      )
      .bind(drawNumber, after?.createdAt ?? '', after?.id ?? '', limit)
      .all<
        Pick<TicketRow, 'id' | 'user_id' | 'zeed' | 'created_at' | 'updated_at'> &
          Pick<TicketResultRow, 'notified_at' | 'notified_verdict'>
      >();
    if (results.length === 0) return [];
    const lines = await this.linesOf(results.map((r) => r.id));
    return results.map((r) => ({
      id: r.id,
      userId: r.user_id,
      zeed: r.zeed,
      lines: lines.get(r.id) ?? [],
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      notifiedAt: r.notified_at,
      notifiedVerdict: r.notified_verdict,
    }));
  }
}

const RESULT_COLUMNS = `ticket_id, draw_number, draw_status, verdict, won, total_lbp, total_known, result_json,
  checked_at, notified_at, notified_verdict`;

const resultValues = (r: TicketResult) => [
  r.ticketId, r.drawNumber, r.drawStatus, r.verdict, r.won ? 1 : 0, r.totalLbp, r.totalKnown ? 1 : 0,
  JSON.stringify(r.result), r.checkedAt, r.notifiedAt, r.notifiedVerdict,
];

/** Leaves what the customer was told as it is. */
const REPLACE_RESULT = `ON CONFLICT (ticket_id, draw_number) DO UPDATE SET
  draw_status = excluded.draw_status, verdict = excluded.verdict, won = excluded.won,
  total_lbp = excluded.total_lbp, total_known = excluded.total_known,
  result_json = excluded.result_json, checked_at = excluded.checked_at`;

export class D1TicketResultRepository implements ITicketResultRepository {
  constructor(private readonly db: D1Database) {}

  async upsert(r: TicketResult): Promise<void> {
    await this.db
      .prepare(`INSERT INTO ticket_results (${RESULT_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ${REPLACE_RESULT}`)
      .bind(...resultValues(r))
      .run();
  }

  async saveChecked(draw: StoredDraw, checked: { ticket: UncheckedTicket; result: TicketResult }[]): Promise<string[]> {
    const [first] = checked;
    if (!first) return [];
    // Selecting from UNCHECKED_TICKETS, in the version that was checked, saves nothing for a ticket
    // that another run, or its owner, got to first.
    const save = this.db.prepare(
      `INSERT INTO ticket_results (${RESULT_COLUMNS})
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       FROM ${UNCHECKED_TICKETS} AND t.id = ? AND t.updated_at = ? AND d.draw_number = ? AND d.fetched_at = ?
       ${REPLACE_RESULT}, notified_at = excluded.notified_at, notified_verdict = excluded.notified_verdict
       RETURNING ticket_id`,
    );
    const closeDone = this.db.prepare(
      `UPDATE tickets SET status = 'checked', updated_at = ?
       WHERE id ${IN_LIST} AND status = 'waiting_draw' AND draw_to - draw_from + 1 = (
         SELECT COUNT(*) FROM ticket_results r
         WHERE r.ticket_id = tickets.id AND r.draw_number BETWEEN draw_from AND draw_to AND r.draw_status = 'confirmed')`,
    );
    const saved = await this.db.batch<{ ticket_id: string }>([
      ...checked.map(({ ticket, result }) =>
        save.bind(...resultValues(result), ticket.id, ticket.updatedAt, draw.result.drawNumber, draw.fetchedAt),
      ),
      closeDone.bind(first.result.checkedAt, JSON.stringify(checked.map((c) => c.ticket.id))),
    ]);
    return saved.flatMap((s) => s.results.map((row) => row.ticket_id));
  }

  async forTickets(ticketIds: string[]): Promise<Map<string, TicketResult[]>> {
    const out = new Map<string, TicketResult[]>();
    if (ticketIds.length === 0) return out;
    const { results } = await this.db
      .prepare(`SELECT * FROM ticket_results WHERE ticket_id ${IN_LIST} ORDER BY draw_number`)
      .bind(JSON.stringify(ticketIds))
      .all<TicketResultRow>();
    for (const row of results) out.set(row.ticket_id, [...(out.get(row.ticket_id) ?? []), toTicketResult(row)]);
    return out;
  }

  async markNotified(ticketId: string, drawNumber: number, verdict: Verdict, now: string): Promise<void> {
    await this.db
      .prepare('UPDATE ticket_results SET notified_at = ?, notified_verdict = ? WHERE ticket_id = ? AND draw_number = ?')
      .bind(now, verdict, ticketId, drawNumber)
      .run();
  }

  async updateNotified(results: TicketResult[]): Promise<void> {
    if (results.length === 0) return;
    const update = this.db.prepare(
      `UPDATE ticket_results SET notified_at = ?, notified_verdict = ?
       WHERE ticket_id = ? AND draw_number = ? AND checked_at = ?`,
    );
    await this.db.batch(
      results.map((r) => update.bind(r.notifiedAt, r.notifiedVerdict, r.ticketId, r.drawNumber, r.checkedAt)),
    );
  }

  async deleteForTicket(ticketId: string): Promise<void> {
    await this.db.prepare('DELETE FROM ticket_results WHERE ticket_id = ?').bind(ticketId).run();
  }

  async provisionalForDraw(drawNumber: number) {
    const { results } = await this.db
      .prepare(
        `SELECT r.ticket_id, t.user_id, r.notified_verdict FROM ticket_results r JOIN tickets t ON t.id = r.ticket_id
         WHERE r.draw_number = ? AND r.draw_status = 'single_source'`,
      )
      .bind(drawNumber)
      .all<Pick<TicketResultRow, 'ticket_id' | 'notified_verdict'> & Pick<TicketRow, 'user_id'>>();
    return results.map((r) => ({ ticketId: r.ticket_id, userId: r.user_id, notifiedVerdict: r.notified_verdict }));
  }

  async deleteProvisionalForDraw(drawNumber: number): Promise<void> {
    await this.db
      .prepare("DELETE FROM ticket_results WHERE draw_number = ? AND draw_status = 'single_source'")
      .bind(drawNumber)
      .run();
  }

  async winsForDraw(drawNumber: number): Promise<TicketResult[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM ticket_results WHERE draw_number = ? AND won = 1 ORDER BY ticket_id')
      .bind(drawNumber)
      .all<TicketResultRow>();
    return results.map(toTicketResult);
  }

  async updateAmounts(results: TicketResult[]): Promise<void> {
    if (results.length === 0) return;
    const update = this.db.prepare(
      `UPDATE ticket_results SET total_lbp = ?, total_known = ?, result_json = ?
       WHERE ticket_id = ? AND draw_number = ? AND checked_at = ?`,
    );
    await this.db.batch(
      results.map((r) =>
        update.bind(r.totalLbp, r.totalKnown ? 1 : 0, JSON.stringify(r.result), r.ticketId, r.drawNumber, r.checkedAt),
      ),
    );
  }
}
