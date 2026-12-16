import type { Verdict } from '../../../enums/verdict';
import {
  type Ticket,
  type TicketResult,
  type TicketResultRow,
  type TicketRow,
  toTicketResult,
} from '../../models/ticket.model';
import type { ITicketRepository, ITicketResultRepository } from '../../repositories_interfaces/api.repository.interface';

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

export class D1TicketRepository implements ITicketRepository {
  constructor(private readonly db: D1Database) {}

  private async withLines(rows: TicketRow[]): Promise<Ticket[]> {
    if (rows.length === 0) return [];
    const { results } = await this.db
      .prepare(`SELECT ticket_id, idx, numbers_json FROM ticket_lines WHERE ticket_id IN (${placeholders(rows.length)}) ORDER BY ticket_id, idx`)
      .bind(...rows.map((r) => r.id))
      .all<{ ticket_id: string; idx: number; numbers_json: string }>();
    const lines = new Map<string, number[][]>();
    for (const l of results) lines.set(l.ticket_id, [...(lines.get(l.ticket_id) ?? []), JSON.parse(l.numbers_json)]);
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

  async waitingForDraw(drawNumber: number, limit: number): Promise<Ticket[]> {
    const { results } = await this.db
      .prepare(
        `SELECT * FROM tickets WHERE status = 'waiting_draw' AND verified = 1 AND draw_from <= ? AND draw_to >= ?
         ORDER BY created_at LIMIT ?`,
      )
      .bind(drawNumber, drawNumber, limit)
      .all<TicketRow>();
    return this.withLines(results);
  }
}

export class D1TicketResultRepository implements ITicketResultRepository {
  constructor(private readonly db: D1Database) {}

  async upsert(r: TicketResult): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO ticket_results (ticket_id, draw_number, draw_status, verdict, won, total_lbp, total_known, result_json,
                                     checked_at, notified_at, notified_verdict)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (ticket_id, draw_number) DO UPDATE SET
           draw_status = excluded.draw_status, verdict = excluded.verdict, won = excluded.won,
           total_lbp = excluded.total_lbp, total_known = excluded.total_known,
           result_json = excluded.result_json, checked_at = excluded.checked_at`,
      )
      .bind(
        r.ticketId, r.drawNumber, r.drawStatus, r.verdict, r.won ? 1 : 0, r.totalLbp, r.totalKnown ? 1 : 0,
        JSON.stringify(r.result), r.checkedAt, r.notifiedAt, r.notifiedVerdict,
      )
      .run();
  }

  async forTickets(ticketIds: string[]): Promise<Map<string, TicketResult[]>> {
    const out = new Map<string, TicketResult[]>();
    if (ticketIds.length === 0) return out;
    const { results } = await this.db
      .prepare(`SELECT * FROM ticket_results WHERE ticket_id IN (${placeholders(ticketIds.length)}) ORDER BY draw_number`)
      .bind(...ticketIds)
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

  async deleteForTicket(ticketId: string): Promise<void> {
    await this.db.prepare('DELETE FROM ticket_results WHERE ticket_id = ?').bind(ticketId).run();
  }

  async provisionalForDraw(drawNumber: number): Promise<TicketResult[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM ticket_results WHERE draw_number = ? AND draw_status = 'single_source'")
      .bind(drawNumber)
      .all<TicketResultRow>();
    return results.map(toTicketResult);
  }

  async deleteProvisionalForDraw(drawNumber: number): Promise<void> {
    await this.db
      .prepare("DELETE FROM ticket_results WHERE draw_number = ? AND draw_status = 'single_source'")
      .bind(drawNumber)
      .run();
  }
}
