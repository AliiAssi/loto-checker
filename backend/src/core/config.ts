import { z } from 'zod';
import type { RulesConfig } from '../domain/types';
import { SYSTEM_PAYOUTS } from '../enums/system-payout';
import { SIGNUP_MODES, type SignupMode } from '../enums/user';
import {
  type ChainEntry,
  type VisionKeyName,
  parseVisionChain,
} from '../infrastructure/clients/vision/provider-chain';
import type { Bindings } from './env';

/**
 * Chosen from scripts/eval-vision.ts (2026-12-14): Groq is fastest (~2.6 s) but has a small
 * tokens-per-minute limit; Gemini Flash-Lite answered every image (~8 s); Nemotron is slow
 * (~20 s) and limited to 50 free requests a day, but as a third company it's the independent
 * tie-breaker; Gemini Flash (~11 s) is the last resort. Dropped: gemini-3.8-flash (mostly
 * timeouts, one wrong reading) and gemini-3.7-flash (timeouts). Override with VISION_PROVIDERS.
 */
export const DEFAULT_VISION_PROVIDERS =
  'groq:qwen/qwen3.8-27b,gemini:gemini-3.5-flash-lite,openrouter:nvidia/nemotron-3.5-super-vl:free,gemini:gemini-3.5-flash';

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);
const nonNegativeInt = (fallback: number) => z.coerce.number().int().nonnegative().default(fallback);

export const envSchema = z.object({
  APP_VERSION: z.string().min(1).default('0.0.0'),
  SYSTEM_PAYOUT: z.enum(SYSTEM_PAYOUTS).default('all_combinations'),
  ZEED_CUMULATIVE: z.stringbool().default(false),
  USD_RATE: z.coerce.number().positive().default(89_500),
  DRAW_WINDOW_BEHIND: nonNegativeInt(60),
  DRAW_WINDOW_AHEAD: nonNegativeInt(20),
  MAX_DRAWS_PER_TICKET: positiveInt(20),
  KNOWN_TICKET_FLAGS: z.string().default('NON'),
  // Results pipeline.
  RESULTS_FETCH_TIMEOUT_MS: positiveInt(15_000),
  SINGLE_SOURCE_AFTER_HOURS: positiveInt(12),
  POLL_MAX_DRAWS_PER_RUN: positiveInt(3),
  BACKFILL_MAX_PER_REQUEST: positiveInt(8),
  MAINTENANCE_BACKFILL_PER_RUN: positiveInt(3),
  MAINTENANCE_BACKFILL_WINDOW: positiveInt(60),
  DRAW_CHECKS_KEEP_DAYS: positiveInt(90),
  RESULTS_PACING_MS: nonNegativeInt(2_000),
  // Secret. Protects /admin; with no token set, /admin is closed.
  ADMIN_TOKEN: z.string().min(16, 'must be at least 16 characters').optional(),
  // Vision (ticket reading). Order matters: the first two healthy models (preferring two
  // different providers) read every ticket; the next one breaks ties.
  VISION_PROVIDERS: z.string().min(1).default(DEFAULT_VISION_PROVIDERS),
  VISION_TIMEOUT_MS: positiveInt(30_000),
  VISION_COOLDOWN_RATE_LIMITED_MIN: positiveInt(10),
  VISION_COOLDOWN_ERROR_MIN: positiveInt(3),
  VISION_COOLDOWN_AUTH_MIN: positiveInt(60),
  /** Ticket types with no real photo in the accuracy eval yet always go to the confirm screen. */
  VISION_UNPROVEN_TYPES_NEED_CONFIRM: z.stringbool().default(true),
  VISION_MAX_IMAGE_BASE64_CHARS: positiveInt(6_000_000),
  // API.
  /** Google OAuth client IDs whose ID tokens we accept (comma-separated; the Web client ID). */
  GOOGLE_CLIENT_IDS: z.string().default(''),
  SIGNUP_MODE: z.enum(SIGNUP_MODES).default('open'),
  SCAN_LIMIT_PER_USER_PER_DAY: positiveInt(30),
  /** Everyone's scans per Beirut day: protects the free AI quotas (~100 scans/day). */
  GLOBAL_SCAN_CAP_PER_DAY: positiveInt(100),
  SESSION_TOUCH_MINUTES: positiveInt(10),
  PUSH_TIMEOUT_MS: positiveInt(10_000),
  /**
   * Waiting tickets checked per run, for all its draws together; the next runs do the rest. Sized for
   * the free plan's 10 ms CPU per run: 200 took 3-9 ms on a fast laptop, 400 took 6-13 ms.
   */
  MATCH_MAX_TICKETS_PER_RUN: positiveInt(200),
  CLAIM_DEADLINE_MONTHS: positiveInt(4),
  /** Origins allowed to call /v1 from a browser (the web app). */
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  /** Local development only: POST /admin/dev/session creates a session without Google. */
  ALLOW_DEV_LOGIN: z.stringbool().default(false),
  /**
   * Email + password accounts. PBKDF2 iterations, sized for the free plan's 10 ms CPU per
   * request (50k ≈ 3.6 ms on an M-series Mac; check with `wrangler tail` after deploying).
   * Raise it on the paid plan: existing hashes are upgraded at the next login.
   */
  PASSWORD_HASH_ITERATIONS: positiveInt(50_000),
  LOGIN_MAX_FAILURES: positiveInt(10),
  LOGIN_WINDOW_MINUTES: positiveInt(15),
  /** The GitHub workflow that may send the predictor's numbers, and its repository's ID. Without both, nothing can. */
  PICK_WORKFLOW: z.string().default(''),
  PICK_REPOSITORY_ID: z.string().default(''),
  // Secrets.
  GEMINI_API_KEY: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  /** Comma-separated: these Google accounts get the admin role at sign-in. */
  ADMIN_EMAILS: z.string().default(''),
  /** Comma-separated: these accounts get the predictor's numbers (a push, and on the home page), like the admins. */
  PICK_EMAILS: z.string().default(''),
  EXPO_ACCESS_TOKEN: z.string().min(1).optional(),
  /** Secret mixed into every password hash. Without it, email + password sign-in is off. */
  PASSWORD_PEPPER: z.string().min(32, 'must be at least 32 characters').optional(),
});

export interface AppConfig {
  appVersion: string;
  rules: RulesConfig;
  /** LBP per USD, for the approximate USD amount. */
  usdRate: number;
  validation: {
    windowBehind: number;
    windowAhead: number;
    maxDrawsPerTicket: number;
    knownFlags: string[];
  };
  results: ResultsConfig;
  vision: VisionConfig;
  api: ApiConfig;
  picks: PicksConfig;
  /** null when no ADMIN_TOKEN secret is set: /admin then refuses everything. */
  adminToken: string | null;
}

export interface ApiConfig {
  googleClientIds: string[];
  /** Lower-case. */
  adminEmails: string[];
  signupMode: SignupMode;
  scanLimitPerUserPerDay: number;
  globalScanCapPerDay: number;
  sessionTouchMinutes: number;
  pushTimeoutMs: number;
  expoAccessToken: string | null;
  matchMaxTicketsPerRun: number;
  claimDeadlineMonths: number;
  corsOrigins: string[];
  allowDevLogin: boolean;
  password: {
    /** null when PASSWORD_PEPPER isn't set: email + password sign-in is then off. */
    pepper: string | null;
    iterations: number;
    maxFailures: number;
    windowMinutes: number;
  };
}

/** The predictor's numbers for the next draw, sent by a GitHub workflow. */
export interface PicksConfig {
  /** "owner/repo/.github/workflows/file.yml@refs/heads/main" */
  workflow: string;
  repositoryId: string;
  /** Lower-case: which accounts get them, the admins' included. */
  emails: string[];
}

const list = (value: string, lower = false) =>
  value
    .split(',')
    .map((s) => (lower ? s.trim().toLowerCase() : s.trim()))
    .filter(Boolean);

export interface VisionConfig {
  chain: ChainEntry[];
  keys: Partial<Record<VisionKeyName, string>>;
  timeoutMs: number;
  cooldownMinutes: { rateLimited: number; error: number; auth: number };
  unprovenTypesNeedConfirm: boolean;
  maxImageBase64Chars: number;
}

export interface ResultsConfig {
  fetchTimeoutMs: number;
  /** With only one site publishing, store the draw as "single_source" this long after the draw. */
  singleSourceAfterHours: number;
  pollMaxDrawsPerRun: number;
  backfillMaxPerRequest: number;
  maintenanceBackfillPerRun: number;
  maintenanceBackfillWindow: number;
  drawChecksKeepDays: number;
  /** Pause between draws when fetching several (loto-libanais.com throttles bursts). */
  pacingMs: number;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`invalid configuration: ${problems.join('; ')}`);
    this.name = 'ConfigError';
  }
}

const cache = new WeakMap<object, AppConfig>();

/** Read and check the Worker's settings. Cached per env object, since it doesn't change. */
export function loadConfig(env: Bindings): AppConfig {
  const cached = cache.get(env);
  if (cached) return cached;

  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  const v = parsed.data;
  const chain = parseVisionChain(v.VISION_PROVIDERS);
  if (chain.problems.length > 0) throw new ConfigError(chain.problems.map((p) => `VISION_PROVIDERS: ${p}`));
  const config: AppConfig = {
    appVersion: v.APP_VERSION,
    rules: { systemPayout: v.SYSTEM_PAYOUT, zeedCumulative: v.ZEED_CUMULATIVE },
    usdRate: v.USD_RATE,
    validation: {
      windowBehind: v.DRAW_WINDOW_BEHIND,
      windowAhead: v.DRAW_WINDOW_AHEAD,
      maxDrawsPerTicket: v.MAX_DRAWS_PER_TICKET,
      knownFlags: v.KNOWN_TICKET_FLAGS.split(',')
        .map((f) => f.trim().toUpperCase())
        .filter(Boolean),
    },
    results: {
      fetchTimeoutMs: v.RESULTS_FETCH_TIMEOUT_MS,
      singleSourceAfterHours: v.SINGLE_SOURCE_AFTER_HOURS,
      pollMaxDrawsPerRun: v.POLL_MAX_DRAWS_PER_RUN,
      backfillMaxPerRequest: v.BACKFILL_MAX_PER_REQUEST,
      maintenanceBackfillPerRun: v.MAINTENANCE_BACKFILL_PER_RUN,
      maintenanceBackfillWindow: v.MAINTENANCE_BACKFILL_WINDOW,
      drawChecksKeepDays: v.DRAW_CHECKS_KEEP_DAYS,
      pacingMs: v.RESULTS_PACING_MS,
    },
    vision: {
      chain: chain.entries,
      keys: {
        ...(v.GEMINI_API_KEY ? { GEMINI_API_KEY: v.GEMINI_API_KEY } : {}),
        ...(v.GROQ_API_KEY ? { GROQ_API_KEY: v.GROQ_API_KEY } : {}),
        ...(v.OPENROUTER_API_KEY ? { OPENROUTER_API_KEY: v.OPENROUTER_API_KEY } : {}),
      },
      timeoutMs: v.VISION_TIMEOUT_MS,
      cooldownMinutes: {
        rateLimited: v.VISION_COOLDOWN_RATE_LIMITED_MIN,
        error: v.VISION_COOLDOWN_ERROR_MIN,
        auth: v.VISION_COOLDOWN_AUTH_MIN,
      },
      unprovenTypesNeedConfirm: v.VISION_UNPROVEN_TYPES_NEED_CONFIRM,
      maxImageBase64Chars: v.VISION_MAX_IMAGE_BASE64_CHARS,
    },
    api: {
      googleClientIds: list(v.GOOGLE_CLIENT_IDS),
      adminEmails: list(v.ADMIN_EMAILS, true),
      signupMode: v.SIGNUP_MODE,
      scanLimitPerUserPerDay: v.SCAN_LIMIT_PER_USER_PER_DAY,
      globalScanCapPerDay: v.GLOBAL_SCAN_CAP_PER_DAY,
      sessionTouchMinutes: v.SESSION_TOUCH_MINUTES,
      pushTimeoutMs: v.PUSH_TIMEOUT_MS,
      expoAccessToken: v.EXPO_ACCESS_TOKEN ?? null,
      matchMaxTicketsPerRun: v.MATCH_MAX_TICKETS_PER_RUN,
      claimDeadlineMonths: v.CLAIM_DEADLINE_MONTHS,
      corsOrigins: list(v.CORS_ORIGINS),
      allowDevLogin: v.ALLOW_DEV_LOGIN,
      password: {
        pepper: v.PASSWORD_PEPPER ?? null,
        iterations: v.PASSWORD_HASH_ITERATIONS,
        maxFailures: v.LOGIN_MAX_FAILURES,
        windowMinutes: v.LOGIN_WINDOW_MINUTES,
      },
    },
    picks: {
      workflow: v.PICK_WORKFLOW,
      repositoryId: v.PICK_REPOSITORY_ID,
      emails: list(`${v.ADMIN_EMAILS},${v.PICK_EMAILS}`, true),
    },
    adminToken: v.ADMIN_TOKEN ?? null,
  };
  cache.set(env, config);
  return config;
}
