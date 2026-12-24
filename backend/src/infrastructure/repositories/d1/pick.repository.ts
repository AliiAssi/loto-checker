import type { NextDrawPick, PickRow, StoredPick } from '../../models/pick.model';
import type { IPickRepository } from '../../repositories_interfaces/api.repository.interface';

function toStoredPick(row: PickRow): StoredPick {
  return {
    drawNumber: row.draw_number,
    main: JSON.parse(row.main_json),
    priceLbp: row.price_lbp,
    ...(row.outlook_json ? { outlook: JSON.parse(row.outlook_json) } : {}),
    sentAt: row.sent_at,
    sentTo: JSON.parse(row.sent_to_json),
  };
}

export class D1PickRepository implements IPickRepository {
  constructor(private readonly db: D1Database) {}

  async add(pick: NextDrawPick, now: string): Promise<StoredPick> {
    const row = await this.db
      .prepare(
        `INSERT INTO picks (draw_number, main_json, price_lbp, outlook_json, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (draw_number) DO UPDATE SET outlook_json = COALESCE(picks.outlook_json, excluded.outlook_json)
         RETURNING *`,
      )
      .bind(pick.drawNumber, JSON.stringify(pick.main), pick.priceLbp, pick.outlook ? JSON.stringify(pick.outlook) : null, now)
      .first<PickRow>();
    return toStoredPick(row as PickRow);
  }

  async list(limit: number): Promise<StoredPick[]> {
    const { results } = await this.db.prepare('SELECT * FROM picks ORDER BY draw_number DESC LIMIT ?').bind(limit).all<PickRow>();
    return results.map(toStoredPick);
  }

  async markSent(drawNumber: number, to: string[], now: string): Promise<void> {
    await this.db
      .prepare('UPDATE picks SET sent_at = ?, sent_to_json = ? WHERE draw_number = ?')
      .bind(now, JSON.stringify(to), drawNumber)
      .run();
  }
}
