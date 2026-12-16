/**
 * What Cloudflare passes to the Worker: the [vars] from wrangler.toml, secrets, and bindings
 * such as the D1 database. String values are read and checked in config.ts.
 */
export interface Bindings {
  /** D1 database (wrangler.toml [[d1_databases]] binding "DB"). */
  DB?: D1Database;

  APP_VERSION?: string;
  SYSTEM_PAYOUT?: string;
  ZEED_CUMULATIVE?: string;
  ZEED_PRIZE_4_LBP?: string;
  ZEED_PRIZE_3_LBP?: string;
  ZEED_PRIZE_2_LBP?: string;
  USD_RATE?: string;
  DRAW_WINDOW_BEHIND?: string;
  DRAW_WINDOW_AHEAD?: string;
  MAX_DRAWS_PER_TICKET?: string;
  KNOWN_TICKET_FLAGS?: string;

  RESULTS_FETCH_TIMEOUT_MS?: string;
  SINGLE_SOURCE_AFTER_HOURS?: string;
  POLL_MAX_DRAWS_PER_RUN?: string;
  BACKFILL_MAX_PER_REQUEST?: string;
  MAINTENANCE_BACKFILL_PER_RUN?: string;
  MAINTENANCE_BACKFILL_WINDOW?: string;
  DRAW_CHECKS_KEEP_DAYS?: string;
  RESULTS_PACING_MS?: string;

  VISION_PROVIDERS?: string;
  VISION_TIMEOUT_MS?: string;
  VISION_COOLDOWN_RATE_LIMITED_MIN?: string;
  VISION_COOLDOWN_ERROR_MIN?: string;
  VISION_COOLDOWN_AUTH_MIN?: string;
  VISION_UNPROVEN_TYPES_NEED_CONFIRM?: string;
  VISION_MAX_IMAGE_BASE64_CHARS?: string;

  GOOGLE_CLIENT_IDS?: string;
  SIGNUP_MODE?: string;
  SCAN_LIMIT_PER_USER_PER_DAY?: string;
  GLOBAL_SCAN_CAP_PER_DAY?: string;
  SESSION_TOUCH_MINUTES?: string;
  PUSH_TIMEOUT_MS?: string;
  MATCH_MAX_TICKETS_PER_RUN?: string;
  CLAIM_DEADLINE_MONTHS?: string;
  CORS_ORIGINS?: string;
  ALLOW_DEV_LOGIN?: string;
  PASSWORD_HASH_ITERATIONS?: string;
  LOGIN_MAX_FAILURES?: string;
  LOGIN_WINDOW_MINUTES?: string;
  PASSWORD_PEPPER?: string;

  /** Secrets (wrangler secret put …). */
  ADMIN_TOKEN?: string;
  ADMIN_EMAILS?: string;
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  EXPO_ACCESS_TOKEN?: string;
}
