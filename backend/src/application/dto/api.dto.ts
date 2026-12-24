import type { DrawOutlook } from '../../enums/draw-outlook';
import type { TicketStatus } from '../../enums/ticket-status';
import type { Platform, UserRole, UserStatus } from '../../enums/user';
import type { Verdict } from '../../enums/verdict';
import type { PickOutlook } from '../../infrastructure/models/pick.model';
import type { User } from '../../infrastructure/models/user.model';
import type { ResultDisplay } from './check-ticket.dto';

export interface UserDto {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  pictureUrl: string | null;
  role: UserRole;
  status: UserStatus;
  notify: boolean;
  signInMethods: ('google' | 'password')[];
}

export const toUserDto = (u: User): UserDto => ({
  id: u.id,
  email: u.email,
  emailVerified: u.emailVerified,
  name: u.name,
  pictureUrl: u.pictureUrl,
  role: u.role,
  status: u.status,
  notify: u.notify,
  signInMethods: [...(u.googleSub ? (['google'] as const) : []), ...(u.passwordHash ? (['password'] as const) : [])],
});

export interface SignInInput {
  idToken: string;
  platform: Platform;
  /** The privacy notice was shown and accepted (required for a new account). */
  acceptedPrivacy: boolean;
}

export interface PasswordSignUpInput {
  name: string;
  email: string;
  password: string;
  platform: Platform;
  acceptedPrivacy: boolean;
}

export interface PasswordSignInInput {
  email: string;
  password: string;
  platform: Platform;
}

/** GET /v1/auth/config: which sign-in options the apps should show. */
export interface AuthConfigDto {
  /** The Google Web client ID for the sign-in button; null hides the button. */
  googleClientId: string | null;
  passwordSignIn: boolean;
  signupMode: 'open' | 'approval';
  passwordMinLength: number;
}

export interface SignInResult {
  /** Send as `Authorization: Bearer <token>`. Shown once; only its hash is stored. */
  token: string;
  user: UserDto;
  isNewUser: boolean;
}

/**
 * The one answer for a whole ticket, even when it covers several draws. It never says
 * "didn't win" while a draw is still to come or not confirmed.
 */
export interface TicketHeadlineDto {
  verdict: Verdict;
  /** The big title of the result screen, e.g. "مبروك! ربحت". */
  title: string;
  /** Short lines under the title. */
  details: string[];
  /** One line for the history list, e.g. "ربحت 2,838,200 ل.ل.". */
  label: string;
  /** Total won over all draws, or the "confirm at the sales point" text; null when nothing was won. */
  amount: string | null;
  amountUsdApprox: string | null;
}

/** One row of the ticket history. */
export interface TicketSummaryDto {
  id: string;
  status: TicketStatus;
  statusLabel: string;
  verified: boolean;
  drawFrom: number | null;
  drawTo: number | null;
  drawDate: string | null;
  lines: number[][];
  zeed: string | null;
  createdAt: string;
  /** The headline result: any win first, else the latest result. null before any result. */
  outcome: { drawNumber: number; verdict: Verdict; label: string; total: string | null } | null;
  headline: TicketHeadlineDto;
  /** e.g. "سحب 2474" or "سحب 2473 و 2474" */
  drawTitle: string;
  /** e.g. "الخميس 10/12"; null when unknown or when the ticket covers several draws. */
  drawDay: string | null;
}

export interface TicketDrawView {
  drawNumber: number;
  /** Known or predicted. */
  drawDate: string | null;
  /** e.g. "الخميس 10/12" */
  drawDay: string | null;
  /** Short answer for this draw, e.g. "ربحت". */
  label: string;
  verdict: Verdict;
  display: ResultDisplay;
}

/** The ticket screen: everything the apps need, in display-ready Arabic. */
export interface TicketDetailDto extends TicketSummaryDto {
  salesPoint: number | null;
  saleDate: string | null;
  flags: string[];
  /** Fields to highlight on the confirm screen, e.g. "lines[0][2]", "zeed", "ticket_type". */
  uncertainFields: string[];
  draws: TicketDrawView[];
}

export type ScanOutcomeDto =
  | { kind: 'ticket'; ticket: TicketDetailDto }
  | { kind: 'retake'; reason: 'not_a_ticket' | 'illegible'; message: string; tips: string[] };

export interface ConfirmTicketInput {
  drawNumber: number;
  lines: number[][];
  zeed: string | null;
  salesPoint?: number | null;
  drawDate?: string | null;
  drawRange?: { from: number; to: number } | null;
}

/** GET /v1/pick: the predictor's numbers for the next draw, on the home page of the accounts that get the push. */
export interface NextPickDto {
  /** e.g. "سحب 2479" */
  drawTitle: string;
  /** e.g. "الاثنين 28/12", going by the usual draw days. */
  drawDay: string;
  /** 6 numbers, ascending. */
  main: number[];
  /** Always shown with them: they win as often as any others. */
  note: string;
}

/** GET /v1/admin/picks: the predictor's numbers for the next draw, and how the earlier ones did. */
export interface PicksDto {
  /** null before any draw is stored. */
  next: {
    drawNumber: number;
    /** e.g. "الاثنين 28/12", going by the usual draw days. */
    day: string;
    /** null until the morning after the last draw. */
    pick: {
      main: number[];
      /** null while the jackpot is not announced. */
      outlook: PickOutlook | null;
      /** null when no phone got it. */
      sentAt: string | null;
      phones: number;
      /** Emails of the accounts whose phones got it. */
      sentTo: string[];
    } | null;
    /** When the pick should be here by now: where to see why it is not. */
    lateUrl: string | null;
  } | null;
  /** Newest first. */
  past: {
    drawNumber: number;
    main: number[];
    level: DrawOutlook | null;
    /** How many of the 6 numbers came out; null while there is no result. */
    matched: number | null;
    /** e.g. "400,000 ل.ل." or "ما ربحت". Prizes are before tax. */
    result: string;
  }[];
  /** What playing the past picks would have cost and won, going by confirmed results only. */
  total: { draws: number; paid: string; won: string } | null;
}
