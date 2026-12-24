import type { DrawEntry } from '../../../domain/schedule';
import type { ZeedPrizes } from '../../../domain/types';
import type { DrawCheckOutcome } from '../../../enums/draw-check-outcome';
import type { DrawCheck, DrawCheckRow, DrawRow, StoredDraw, StoredDrawStatus } from '../../models/draw.model';
import type {
  IDrawCalendarRepository,
  IDrawCheckRepository,
  IDrawRepository,
} from '../../repositories_interfaces/draw.repository.interface';
import { UNCHECKED_TICKETS } from './sql';

function toStoredDraw(row: DrawRow): StoredDraw {
  return {
    result: {
      drawNumber: row.draw_number,
      drawDate: row.draw_date,
      numbers: { main: JSON.parse(row.main_json), bonus: row.bonus, zeed: row.zeed },
      lotoPrizes: JSON.parse(row.loto_prizes_json),
      zeedPrizes: JSON.parse(row.zeed_prizes_json),
    },
    status: row.status,
    zeedWinners: row.zeed_winners,
    sources: JSON.parse(row.sources_json),
    firstSeenAt: row.first_seen_at,
    fetchedAt: row.fetched_at,
    confirmedAt: row.confirmed_at,
  };
}

export class D1DrawRepository implements IDrawRepository {
  constructor(private readonly db: D1Database) {}

  async get(drawNumber: number): Promise<StoredDraw | null> {
    const row = await this.db.prepare('SELECT * FROM draws WHERE draw_number = ?').bind(drawNumber).first<DrawRow>();
    return row ? toStoredDraw(row) : null;
  }

  async latest(): Promise<StoredDraw | null> {
    const row = await this.db.prepare('SELECT * FROM draws ORDER BY draw_number DESC LIMIT 1').first<DrawRow>();
    return row ? toStoredDraw(row) : null;
  }

  async listByStatus(status: StoredDrawStatus, limit: number, order: 'newest' | 'oldest' = 'newest'): Promise<StoredDraw[]> {
    const direction = order === 'oldest' ? 'ASC' : 'DESC';
    const { results } = await this.db
      .prepare(`SELECT * FROM draws WHERE status = ? ORDER BY draw_number ${direction} LIMIT ?`)
      .bind(status, limit)
      .all<DrawRow>();
    return results.map(toStoredDraw);
  }

  async between(from: number, to: number): Promise<StoredDraw[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM draws WHERE draw_number BETWEEN ? AND ?')
      .bind(from, to)
      .all<DrawRow>();
    return results.map(toStoredDraw);
  }

  async numbersBetween(from: number, to: number): Promise<number[]> {
    const { results } = await this.db
      .prepare('SELECT draw_number FROM draws WHERE draw_number BETWEEN ? AND ? ORDER BY draw_number')
      .bind(from, to)
      .all<{ draw_number: number }>();
    return results.map((r) => r.draw_number);
  }

  async withUncheckedTickets(limit: number): Promise<StoredDraw[]> {
    const { results } = await this.db
      .prepare(
        `SELECT * FROM draws WHERE draw_number IN (SELECT d.draw_number FROM ${UNCHECKED_TICKETS})
         ORDER BY draw_number DESC LIMIT ?`,
      )
      .bind(limit)
      .all<DrawRow>();
    return results.map(toStoredDraw);
  }

  async save(draw: StoredDraw): Promise<void> {
    const r = draw.result;
    await this.db
      .prepare(
        `INSERT INTO draws (draw_number, draw_date, main_json, bonus, zeed, loto_prizes_json, zeed_prizes_json,
                            zeed_winners, status, sources_json, first_seen_at, fetched_at, confirmed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (draw_number) DO UPDATE SET
           draw_date = excluded.draw_date, main_json = excluded.main_json, bonus = excluded.bonus,
           zeed = excluded.zeed, loto_prizes_json = excluded.loto_prizes_json,
           zeed_prizes_json = excluded.zeed_prizes_json, zeed_winners = excluded.zeed_winners,
           status = excluded.status, sources_json = excluded.sources_json,
           fetched_at = excluded.fetched_at, confirmed_at = excluded.confirmed_at`,
      )
      .bind(
        r.drawNumber,
        r.drawDate,
        JSON.stringify(r.numbers.main),
        r.numbers.bonus,
        r.numbers.zeed,
        JSON.stringify(r.lotoPrizes),
        JSON.stringify(r.zeedPrizes),
        draw.zeedWinners,
        draw.status,
        JSON.stringify(draw.sources),
        draw.firstSeenAt,
        draw.fetchedAt,
        draw.confirmedAt,
      )
      .run();
  }

  async setZeedPrizes(drawNumber: number, prizes: ZeedPrizes): Promise<void> {
    await this.db
      .prepare('UPDATE draws SET zeed_prizes_json = ? WHERE draw_number = ?')
      .bind(JSON.stringify(prizes), drawNumber)
      .run();
  }

  async delete(drawNumber: number): Promise<void> {
    await this.db.prepare('DELETE FROM draws WHERE draw_number = ?').bind(drawNumber).run();
  }
}

export class D1DrawCalendarRepository implements IDrawCalendarRepository {
  constructor(private readonly db: D1Database) {}

  async all(): Promise<DrawEntry[]> {
    const { results } = await this.db
      .prepare('SELECT draw_number, draw_date FROM draw_calendar ORDER BY draw_number')
      .all<{ draw_number: number; draw_date: string }>();
    return results.map((r) => ({ number: r.draw_number, date: r.draw_date }));
  }

  async upsertMany(entries: DrawEntry[], updatedAt: string): Promise<void> {
    if (entries.length === 0) return;
    const stmt = this.db.prepare(
      `INSERT INTO draw_calendar (draw_number, draw_date, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (draw_number) DO UPDATE SET draw_date = excluded.draw_date, updated_at = excluded.updated_at`,
    );
    await this.db.batch(entries.map((e) => stmt.bind(e.number, e.date, updatedAt)));
  }
}

export class D1DrawCheckRepository implements IDrawCheckRepository {
  constructor(private readonly db: D1Database) {}

  async add(check: DrawCheck): Promise<void> {
    await this.db
      .prepare('INSERT INTO draw_checks (draw_number, checked_at, outcome, detail_json) VALUES (?, ?, ?, ?)')
      .bind(check.drawNumber, check.checkedAt, check.outcome, check.detail ? JSON.stringify(check.detail) : null)
      .run();
  }

  async recent(limit: number, outcomes?: readonly DrawCheckOutcome[]): Promise<DrawCheck[]> {
    const filter = outcomes?.length ? `WHERE outcome IN (${outcomes.map(() => '?').join(', ')})` : '';
    const { results } = await this.db
      .prepare(`SELECT * FROM draw_checks ${filter} ORDER BY id DESC LIMIT ?`)
      .bind(...(outcomes ?? []), limit)
      .all<DrawCheckRow>();
    return results.map((r) => ({
      id: r.id,
      drawNumber: r.draw_number,
      checkedAt: r.checked_at,
      outcome: r.outcome,
      ...(r.detail_json ? { detail: JSON.parse(r.detail_json) } : {}),
    }));
  }

  async prune(olderThan: string): Promise<number> {
    const res = await this.db.prepare('DELETE FROM draw_checks WHERE checked_at < ?').bind(olderThan).run();
    return res.meta.changes ?? 0;
  }
}
