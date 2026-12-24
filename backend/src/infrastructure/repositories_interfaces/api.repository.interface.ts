import type { ActivityType } from '../../enums/activity-type';
import type { UserStatus } from '../../enums/user';
import type { Verdict } from '../../enums/verdict';
import type { ActivityEntry } from '../models/activity.model';
import type { StoredDraw } from '../models/draw.model';
import type { NextDrawPick, StoredPick } from '../models/pick.model';
import type { Ticket, TicketResult, UncheckedTicket } from '../models/ticket.model';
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
  clearPushTokens(pushTokens: string[]): Promise<void>;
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
  /** Waiting tickets with no up-to-date result for this stored draw, oldest first; `after` is a cursor. */
  uncheckedForDraw(drawNumber: number, limit: number, after?: UncheckedTicket): Promise<UncheckedTicket[]>;
}

export interface ITicketResultRepository {
  upsert(result: TicketResult): Promise<void>;
  /**
   * Saves these results of one draw and closes the tickets that are done, all or nothing. Skips a ticket
   * that was checked, corrected or deleted since it was read. Returns the IDs of the tickets it saved.
   */
  saveChecked(draw: StoredDraw, checked: { ticket: UncheckedTicket; result: TicketResult }[]): Promise<string[]>;
  forTickets(ticketIds: string[]): Promise<Map<string, TicketResult[]>>;
  /** The customer was told this verdict (on screen or by push). */
  markNotified(ticketId: string, drawNumber: number, verdict: Verdict, now: string): Promise<void>;
  /** Stores only what these customers were told (notifiedAt, notifiedVerdict), unless they were checked again since. */
  updateNotified(results: TicketResult[]): Promise<void>;
  deleteForTicket(ticketId: string): Promise<void>;
  /** Who has a result from a single-source draw (to take back if that draw is withdrawn), and what they were told. */
  provisionalForDraw(drawNumber: number): Promise<{ ticketId: string; userId: string; notifiedVerdict: Verdict | null }[]>;
  deleteProvisionalForDraw(drawNumber: number): Promise<void>;
  winsForDraw(drawNumber: number): Promise<TicketResult[]>;
  /** Changes only the amounts, and only of results not checked again or deleted since they were read. */
  updateAmounts(results: TicketResult[]): Promise<void>;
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
  add(entries: ActivityEntry[]): Promise<void>;
  /** Newest first; `beforeId` is a cursor. */
  list(options: { limit: number; beforeId?: number; type?: ActivityType; userId?: string }): Promise<ActivityEntry[]>;
}

/** The predictor's numbers, one pick per draw. */
export interface IPickRepository {
  /** Returns the draw's pick as stored: an earlier one stays, and only an outlook it did not have is added. */
  add(pick: NextDrawPick, now: string): Promise<StoredPick>;
  /** Newest draw first. */
  list(limit: number): Promise<StoredPick[]>;
  /** `to`: one user ID per phone that got it. */
  markSent(drawNumber: number, to: string[], now: string): Promise<void>;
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
