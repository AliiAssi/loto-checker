import type { ActivityType } from '../../../enums/activity-type';
import type { UserStatus } from '../../../enums/user';
import type { ActivityEntry, ActivityRow } from '../../models/activity.model';
import { type UserRow, toUser } from '../../models/user.model';
import type {
  AdminOverviewCounts,
  AdminUserRow,
  AdminWinRow,
  IActivityRepository,
  IAdminRepository,
  IUsageRepository,
} from '../../repositories_interfaces/api.repository.interface';

export class D1UsageRepository implements IUsageRepository {
  constructor(private readonly db: D1Database) {}

  async incrementUser(userId: string, day: string): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO scan_usage (user_id, day, count) VALUES (?, ?, 1)
         ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1 RETURNING count`,
      )
      .bind(userId, day)
      .first<{ count: number }>();
    return row?.count ?? 1;
  }

  async decrementUser(userId: string, day: string): Promise<void> {
    await this.db
      .prepare('UPDATE scan_usage SET count = MAX(count - 1, 0) WHERE user_id = ? AND day = ?')
      .bind(userId, day)
      .run();
  }

  async user(userId: string, day: string): Promise<number> {
    const row = await this.db
      .prepare('SELECT count FROM scan_usage WHERE user_id = ? AND day = ?')
      .bind(userId, day)
      .first<{ count: number }>();
    return row?.count ?? 0;
  }

  async incrementGlobal(day: string): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO global_usage (day, scans) VALUES (?, 1)
         ON CONFLICT (day) DO UPDATE SET scans = scans + 1 RETURNING scans`,
      )
      .bind(day)
      .first<{ scans: number }>();
    return row?.scans ?? 1;
  }

  async decrementGlobal(day: string): Promise<void> {
    await this.db.prepare('UPDATE global_usage SET scans = MAX(scans - 1, 0) WHERE day = ?').bind(day).run();
  }

  async global(day: string): Promise<number> {
    const row = await this.db.prepare('SELECT scans FROM global_usage WHERE day = ?').bind(day).first<{ scans: number }>();
    return row?.scans ?? 0;
  }
}

export class D1ActivityRepository implements IActivityRepository {
  constructor(private readonly db: D1Database) {}

  async add(entries: ActivityEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const insert = this.db.prepare('INSERT INTO activity (user_id, type, payload_json, created_at) VALUES (?, ?, ?, ?)');
    await this.db.batch(
      entries.map((e) => insert.bind(e.userId, e.type, e.payload ? JSON.stringify(e.payload) : null, e.createdAt)),
    );
  }

  async list(o: { limit: number; beforeId?: number; type?: ActivityType; userId?: string }): Promise<ActivityEntry[]> {
    const where: string[] = [];
    const values: unknown[] = [];
    if (o.beforeId !== undefined) {
      where.push('id < ?');
      values.push(o.beforeId);
    }
    if (o.type) {
      where.push('type = ?');
      values.push(o.type);
    }
    if (o.userId) {
      where.push('user_id = ?');
      values.push(o.userId);
    }
    const { results } = await this.db
      .prepare(`SELECT * FROM activity ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`)
      .bind(...values, o.limit)
      .all<ActivityRow>();
    return results.map((r) => ({
      id: r.id,
      userId: r.user_id,
      type: r.type,
      ...(r.payload_json ? { payload: JSON.parse(r.payload_json) } : {}),
      createdAt: r.created_at,
    }));
  }
}

export class D1AdminRepository implements IAdminRepository {
  constructor(private readonly db: D1Database) {}

  async overview(day: string, todayStartIso: string, thirtyDaysAgoIso: string): Promise<AdminOverviewCounts> {
    const [statuses, newUsers, scans, tickets, wins] = await this.db.batch([
      this.db.prepare('SELECT status, COUNT(*) AS n FROM users GROUP BY status'),
      this.db.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?').bind(todayStartIso),
      this.db.prepare('SELECT scans AS n FROM global_usage WHERE day = ?').bind(day),
      this.db.prepare('SELECT status, COUNT(*) AS n FROM tickets GROUP BY status'),
      this.db.prepare('SELECT COUNT(*) AS n FROM ticket_results WHERE won = 1 AND checked_at >= ?').bind(thirtyDaysAgoIso),
    ]);
    const users: Record<UserStatus, number> = { active: 0, pending: 0, blocked: 0 };
    for (const r of (statuses?.results ?? []) as { status: UserStatus; n: number }[]) users[r.status] = r.n;
    const ticketCounts = new Map(((tickets?.results ?? []) as { status: string; n: number }[]).map((r) => [r.status, r.n]));
    const first = (r: D1Result | undefined) => ((r?.results?.[0] as { n?: number } | undefined)?.n ?? 0);
    return {
      users,
      newUsersToday: first(newUsers),
      scansToday: first(scans),
      ticketsNeedingConfirm: ticketCounts.get('needs_confirm') ?? 0,
      ticketsWaiting: ticketCounts.get('waiting_draw') ?? 0,
      winsLast30Days: first(wins),
    };
  }

  async users(o: { limit: number; offset: number; status?: UserStatus; day: string }): Promise<AdminUserRow[]> {
    const { results } = await this.db
      .prepare(
        `SELECT u.*,
           (SELECT COUNT(*) FROM tickets t WHERE t.user_id = u.id) AS ticket_count,
           (SELECT count FROM scan_usage s WHERE s.user_id = u.id AND s.day = ?) AS scans_today,
           (SELECT MAX(created_at) FROM activity a WHERE a.user_id = u.id) AS last_activity_at
         FROM users u ${o.status ? 'WHERE u.status = ?' : ''}
         ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
      )
      .bind(...(o.status ? [o.day, o.status, o.limit, o.offset] : [o.day, o.limit, o.offset]))
      .all<UserRow & { ticket_count: number; scans_today: number | null; last_activity_at: string | null }>();
    return results.map((r) => ({
      user: toUser(r),
      tickets: r.ticket_count,
      scansToday: r.scans_today ?? 0,
      lastActivityAt: r.last_activity_at,
    }));
  }

  async wins(o: { limit: number; drawNumber?: number }): Promise<AdminWinRow[]> {
    const { results } = await this.db
      .prepare(
        `SELECT r.*, t.user_id, u.name AS user_name, u.email AS user_email
         FROM ticket_results r JOIN tickets t ON t.id = r.ticket_id JOIN users u ON u.id = t.user_id
         WHERE r.won = 1 ${o.drawNumber !== undefined ? 'AND r.draw_number = ?' : ''}
         ORDER BY r.draw_number DESC, r.checked_at DESC LIMIT ?`,
      )
      .bind(...(o.drawNumber !== undefined ? [o.drawNumber, o.limit] : [o.limit]))
      .all<{
        ticket_id: string;
        draw_number: number;
        draw_status: string;
        verdict: AdminWinRow['verdict'];
        total_lbp: number | null;
        total_known: number;
        result_json: string;
        checked_at: string;
        user_id: string;
        user_name: string;
        user_email: string;
      }>();
    return results.map((r) => ({
      drawNumber: r.draw_number,
      ticketId: r.ticket_id,
      userId: r.user_id,
      userName: r.user_name,
      userEmail: r.user_email,
      verdict: r.verdict,
      drawStatus: r.draw_status,
      totalLbp: r.total_lbp,
      totalKnown: r.total_known === 1,
      result: JSON.parse(r.result_json),
      checkedAt: r.checked_at,
    }));
  }

  async staleNeedsConfirm(olderThanIso: string, limit: number) {
    const { results } = await this.db
      .prepare(
        `SELECT t.id AS ticket_id, t.user_id, u.name AS user_name, t.created_at FROM tickets t JOIN users u ON u.id = t.user_id
         WHERE t.status = 'needs_confirm' AND t.created_at < ? ORDER BY t.created_at DESC LIMIT ?`,
      )
      .bind(olderThanIso, limit)
      .all<{ ticket_id: string; user_id: string; user_name: string; created_at: string }>();
    return results.map((r) => ({ ticketId: r.ticket_id, userId: r.user_id, userName: r.user_name, createdAt: r.created_at }));
  }
}
