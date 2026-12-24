import {
  type Session,
  type SessionRow,
  type User,
  type UserRow,
  toSession,
  toUser,
} from '../../models/user.model';
import type {
  IAuthAttemptRepository,
  ISessionRepository,
  IUserRepository,
  UserPatch,
} from '../../repositories_interfaces/api.repository.interface';
import { IN_LIST } from './sql';

const BOOLEAN_COLUMNS = new Set<keyof UserPatch>(['notify', 'emailVerified']);

const USER_COLUMNS: Record<keyof UserPatch, string> = {
  googleSub: 'google_sub',
  emailVerified: 'email_verified',
  passwordHash: 'password_hash',
  email: 'email',
  name: 'name',
  pictureUrl: 'picture_url',
  role: 'role',
  status: 'status',
  notify: 'notify',
  privacyAcceptedAt: 'privacy_accepted_at',
  lastSeenAt: 'last_seen_at',
};

export class D1UserRepository implements IUserRepository {
  constructor(private readonly db: D1Database) {}

  async findById(id: string): Promise<User | null> {
    const row = await this.db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
    return row ? toUser(row) : null;
  }

  async findByGoogleSub(googleSub: string): Promise<User | null> {
    const row = await this.db.prepare('SELECT * FROM users WHERE google_sub = ?').bind(googleSub).first<UserRow>();
    return row ? toUser(row) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = await this.db.prepare('SELECT * FROM users WHERE email = ?').bind(email.toLowerCase()).first<UserRow>();
    return row ? toUser(row) : null;
  }

  async create(u: User): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO users (id, google_sub, email, email_verified, password_hash, name, picture_url, role, status, notify,
                            privacy_accepted_at, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        u.id, u.googleSub, u.email.toLowerCase(), u.emailVerified ? 1 : 0, u.passwordHash, u.name, u.pictureUrl,
        u.role, u.status, u.notify ? 1 : 0, u.privacyAcceptedAt, u.createdAt, u.lastSeenAt,
      )
      .run();
  }

  async update(id: string, patch: UserPatch): Promise<void> {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined) as [keyof UserPatch, unknown][];
    if (entries.length === 0) return;
    const sets = entries.map(([k]) => `${USER_COLUMNS[k]} = ?`).join(', ');
    const values = entries.map(([k, v]) => (BOOLEAN_COLUMNS.has(k) ? (v ? 1 : 0) : v));
    await this.db.prepare(`UPDATE users SET ${sets} WHERE id = ?`).bind(...values, id).run();
  }
}

export class D1AuthAttemptRepository implements IAuthAttemptRepository {
  constructor(private readonly db: D1Database) {}

  async failures(key: string, since: string): Promise<number> {
    const row = await this.db
      .prepare('SELECT failures FROM auth_attempts WHERE key = ? AND window_start >= ?')
      .bind(key, since)
      .first<{ failures: number }>();
    return row?.failures ?? 0;
  }

  async recordFailure(key: string, now: string, since: string): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO auth_attempts (key, window_start, failures) VALUES (?, ?, 1)
         ON CONFLICT (key) DO UPDATE SET
           failures = CASE WHEN auth_attempts.window_start < ? THEN 1 ELSE auth_attempts.failures + 1 END,
           window_start = CASE WHEN auth_attempts.window_start < ? THEN excluded.window_start ELSE auth_attempts.window_start END`,
      )
      .bind(key, now, since, since)
      .run();
  }

  async clear(key: string): Promise<void> {
    await this.db.prepare('DELETE FROM auth_attempts WHERE key = ?').bind(key).run();
  }
}

export class D1SessionRepository implements ISessionRepository {
  constructor(private readonly db: D1Database) {}

  async create(s: Session): Promise<void> {
    await this.db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, platform, push_token, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(s.tokenHash, s.userId, s.platform, s.pushToken, s.createdAt, s.lastUsedAt)
      .run();
  }

  async findWithUser(tokenHash: string): Promise<{ session: Session; user: User } | null> {
    const row = await this.db
      .prepare(
        `SELECT s.token_hash, s.user_id, s.platform, s.push_token, s.created_at AS s_created_at, s.last_used_at, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      )
      .bind(tokenHash)
      .first<SessionRow & UserRow & { s_created_at: string }>();
    if (!row) return null;
    return { session: toSession({ ...row, created_at: row.s_created_at }), user: toUser(row) };
  }

  async touch(tokenHash: string, now: string): Promise<void> {
    await this.db.prepare('UPDATE sessions SET last_used_at = ? WHERE token_hash = ?').bind(now, tokenHash).run();
  }

  async delete(tokenHash: string): Promise<void> {
    await this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
  }

  async setPushToken(tokenHash: string, pushToken: string | null): Promise<void> {
    const statements = [this.db.prepare('UPDATE sessions SET push_token = ? WHERE token_hash = ?').bind(pushToken, tokenHash)];
    if (pushToken) {
      statements.unshift(
        this.db.prepare('UPDATE sessions SET push_token = NULL WHERE push_token = ? AND token_hash != ?').bind(pushToken, tokenHash),
      );
    }
    await this.db.batch(statements);
  }

  async pushTokensForUsers(userIds: string[]): Promise<{ userId: string; pushToken: string }[]> {
    if (userIds.length === 0) return [];
    const { results } = await this.db
      .prepare(
        `SELECT s.user_id, s.push_token FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.push_token IS NOT NULL AND u.notify = 1 AND u.status = 'active'
           AND s.user_id ${IN_LIST}`,
      )
      .bind(JSON.stringify(userIds))
      .all<{ user_id: string; push_token: string }>();
    return results.map((r) => ({ userId: r.user_id, pushToken: r.push_token }));
  }

  clearPushToken(pushToken: string): Promise<void> {
    return this.clearPushTokens([pushToken]);
  }

  async clearPushTokens(pushTokens: string[]): Promise<void> {
    if (pushTokens.length === 0) return;
    await this.db
      .prepare(`UPDATE sessions SET push_token = NULL WHERE push_token ${IN_LIST}`)
      .bind(JSON.stringify(pushTokens))
      .run();
  }
}
