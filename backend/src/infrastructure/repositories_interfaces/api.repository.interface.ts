import type { ActivityType } from '../../enums/activity-type';
import type { UserStatus } from '../../enums/user';
import type { Verdict } from '../../enums/verdict';
import type { ActivityEntry } from '../models/activity.model';
import type { Ticket, TicketResult } from '../models/ticket.model';
import type { Session, User } from '../models/user.model';

export type UserPatch = Partial<
  Pick<
    User,
    | 'googleSub'
    | 'email'
    | 'emailVerified'
    | 'passwordHash'
    | 'name'
    | 'pictureUrl'
    | 'role'
    | 'status'
    | 'notify'
    | 'privacyAcceptedAt'
    | 'lastSeenAt'
  >
>;

export interface IUserRepository {
  findById(id: string): Promise<User | null>;
  findByGoogleSub(googleSub: string): Promise<User | null>;
  /** Email is matched lower-case. */
  findByEmail(email: string): Promise<User | null>;
  create(user: User): Promise<void>;
  update(id: string, patch: UserPatch): Promise<void>;
}

/** Failed password logins, counted per key (e.g. "login:<email>") within a time window. */
export interface IAuthAttemptRepository {
  /** Failures recorded since `since` (ISO time). */
  failures(key: string, since: string): Promise<number>;
  /** Adds a failure; a window older than `since` starts over. */
  recordFailure(key: string, now: string, since: string): Promise<void>;
  clear(key: string): Promise<void>;
}

export interface ISessionRepository {
  create(session: Session): Promise<void>;
  findWithUser(tokenHash: string): Promise<{ session: Session; user: User } | null>;
  touch(tokenHash: string, now: string): Promise<void>;
  delete(tokenHash: string): Promise<void>;
  deleteAllForUser(userId: string): Promise<void>;
  /** Also removes the same push token from any other session (a phone signing in again). */
  setPushToken(tokenHash: string, pushToken: string | null): Promise<void>;
  /** Push tokens of active users who have notifications on. */
  pushTokensForUsers(userIds: string[]): Promise<{ userId: string; pushToken: string }[]>;
  clearPushToken(pushToken: string): Promise<void>;
}

export interface ITicketRepository {
  create(ticket: Ticket): Promise<void>;
  get(id: string): Promise<Ticket | null>;
  /** null unless the ticket belongs to this user. */
  getForUser(id: string, userId: string): Promise<Ticket | null>;
  /** Newest first; `before` is a createdAt cursor. */
  listForUser(userId: string, limit: number, before?: string): Promise<Ticket[]>;
  update(ticket: Ticket): Promise<void>;
  delete(id: string): Promise<void>;
  /** Verified tickets waiting on a draw within their range. */
  waitingForDraw(drawNumber: number, limit: number): Promise<Ticket[]>;
}

export interface ITicketResultRepository {
  upsert(result: TicketResult): Promise<void>;
  forTickets(ticketIds: string[]): Promise<Map<string, TicketResult[]>>;
  /** The customer was told this verdict (on screen or by push). */
  markNotified(ticketId: string, drawNumber: number, verdict: Verdict, now: string): Promise<void>;
  deleteForTicket(ticketId: string): Promise<void>;
  /** Results computed from a single-source draw (to take back if that draw is withdrawn). */
  provisionalForDraw(drawNumber: number): Promise<TicketResult[]>;
  deleteProvisionalForDraw(drawNumber: number): Promise<void>;
}

export interface IUsageRepository {
  /** Adds one scan and returns the new count. */
  incrementUser(userId: string, day: string): Promise<number>;
  decrementUser(userId: string, day: string): Promise<void>;
  user(userId: string, day: string): Promise<number>;
  incrementGlobal(day: string): Promise<number>;
  decrementGlobal(day: string): Promise<void>;
  global(day: string): Promise<number>;
}

export interface IActivityRepository {
  add(entry: ActivityEntry): Promise<void>;
  /** Newest first; `beforeId` is a cursor. */
  list(options: { limit: number; beforeId?: number; type?: ActivityType; userId?: string }): Promise<ActivityEntry[]>;
}

export interface AdminUserRow {
  user: User;
  tickets: number;
  scansToday: number;
  lastActivityAt: string | null;
}

export interface AdminWinRow {
  drawNumber: number;
  ticketId: string;
  userId: string;
  userName: string;
  userEmail: string;
  verdict: Verdict;
  drawStatus: string;
  totalLbp: number | null;
  totalKnown: boolean;
  result: TicketResult['result'];
  checkedAt: string;
}

export interface AdminOverviewCounts {
  users: Record<UserStatus, number>;
  newUsersToday: number;
  scansToday: number;
  ticketsNeedingConfirm: number;
  ticketsWaiting: number;
  winsLast30Days: number;
}

/** Read-only queries across tables for the admin dashboard. */
export interface IAdminRepository {
  overview(day: string, todayStartIso: string, thirtyDaysAgoIso: string): Promise<AdminOverviewCounts>;
  users(options: { limit: number; offset: number; status?: UserStatus; day: string }): Promise<AdminUserRow[]>;
  wins(options: { limit: number; drawNumber?: number }): Promise<AdminWinRow[]>;
  /** Tickets left on the confirm screen since before the given time. */
  staleNeedsConfirm(olderThanIso: string, limit: number): Promise<{ ticketId: string; userId: string; userName: string; createdAt: string }[]>;
}
