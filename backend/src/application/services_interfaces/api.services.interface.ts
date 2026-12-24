import type { ActivityType } from '../../enums/activity-type';
import type { Platform, UserStatus } from '../../enums/user';
import type { Verdict } from '../../enums/verdict';
import type { VisionImage } from '../../infrastructure/clients_interfaces/vision-provider.interface';
import type { ActivityEntry } from '../../infrastructure/models/activity.model';
import type { NextDrawPick } from '../../infrastructure/models/pick.model';
import type { Session, User } from '../../infrastructure/models/user.model';
import type {
  AuthConfigDto,
  ConfirmTicketInput,
  NextPickDto,
  PasswordSignInInput,
  PasswordSignUpInput,
  PicksDto,
  ScanOutcomeDto,
  SignInInput,
  SignInResult,
  TicketDetailDto,
  TicketSummaryDto,
  UserDto,
} from '../dto/api.dto';
import type { ScanReadingResult } from '../dto/ticket-reading.dto';

export interface AuthContext {
  user: User;
  session: Session;
}

export interface IAuthService {
  config(): AuthConfigDto;
  signInWithGoogle(input: SignInInput, now: Date): Promise<SignInResult>;
  signUpWithPassword(input: PasswordSignUpInput, now: Date): Promise<SignInResult>;
  signInWithPassword(input: PasswordSignInInput, now: Date): Promise<SignInResult>;
  /** Local development only (ALLOW_DEV_LOGIN): a session without Google. */
  devSignIn(input: { email: string; name: string; platform: Platform }, now: Date): Promise<SignInResult>;
  /** The signed-in user for a Bearer token; throws UnauthorizedError. */
  authenticate(token: string, now: Date): Promise<AuthContext>;
  signOut(session: Session): Promise<void>;
}

export interface IAccountService {
  me(user: User, now: Date): Promise<{ user: UserDto; scansToday: number; scanLimitPerDay: number }>;
  update(user: User, patch: { name?: string; notify?: boolean }): Promise<UserDto>;
  setPushToken(session: Session, pushToken: string | null): Promise<void>;
}

export interface IScanService {
  scan(user: User, image: VisionImage, now: Date): Promise<ScanOutcomeDto>;
}

export interface ITicketService {
  createFromReading(user: User, reading: Extract<ScanReadingResult, { kind: 'reading' }>, now: Date): Promise<TicketDetailDto>;
  confirm(user: User, ticketId: string, input: ConfirmTicketInput, now: Date): Promise<TicketDetailDto>;
  get(user: User, ticketId: string): Promise<TicketDetailDto>;
  list(user: User, limit: number, before?: string): Promise<TicketSummaryDto[]>;
  delete(user: User, ticketId: string): Promise<void>;
}

export interface TicketNotification {
  userId: string;
  ticketId: string;
  drawNumber: number;
  verdict: Verdict;
  body: string;
}

export interface INotificationService {
  /** Push tokens per customer, without those who have no phone or turned notifications off. */
  phonesOf(userIds: string[]): Promise<Map<string, string[]>>;
  /** Push to those phones, once. Returns the notifications that all of the customer's phones refused. */
  send(items: TicketNotification[], phones: Map<string, string[]>, now: Date): Promise<TicketNotification[]>;
}

export interface IPickService {
  /**
   * Keep a pick, and push it once to the phones of the admins and PICK_EMAILS. `sent` counts the phones that got it.
   * A draw keeps the numbers it got first: sending it again only adds a jackpot that was not announced before.
   */
  receive(pick: NextDrawPick, now: Date): Promise<{ sent: number; alreadySent: boolean }>;
  /** For the home page: the next draw's pick, until that draw is held. null for accounts that do not get the push. */
  forUser(user: User, now: Date): Promise<NextPickDto | null>;
  /** For the dashboard: the next draw's pick, and how the earlier ones did. */
  report(now: Date): Promise<PicksDto>;
  /** The next draw, when its pick should be here by now, and where to see why it is not. */
  late(now: Date): Promise<{ drawNumber: number; url: string } | null>;
}

export interface IActivityService {
  /** Never throws: the activity log must not break a request. */
  record(userId: string | null, type: ActivityType, payload: Record<string, unknown> | undefined, now: Date): Promise<void>;
  recordMany(entries: Omit<ActivityEntry, 'id' | 'createdAt'>[], now: Date): Promise<void>;
  list(options: { limit: number; beforeId?: number; type?: ActivityType; userId?: string }): Promise<ActivityEntry[]>;
}

export interface IAdminService {
  overview(now: Date): Promise<Record<string, unknown>>;
  users(options: { limit: number; offset: number; status?: UserStatus }, now: Date): Promise<Record<string, unknown>[]>;
  setUserStatus(admin: User, userId: string, status: UserStatus, now: Date): Promise<UserDto>;
  wins(options: { limit: number; drawNumber?: number }): Promise<Record<string, unknown>[]>;
  problems(now: Date): Promise<Record<string, unknown>>;
}
