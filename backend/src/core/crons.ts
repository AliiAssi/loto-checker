/**
 * Cron triggers (UTC). Must match [triggers] crons in wrangler.toml (a test checks this).
 * Beirut is UTC+2 in winter and UTC+3 in summer, so the 19:30 draw is 17:30 or 16:30 UTC.
 */
export const CRONS = {
  /** Every 10 minutes in the draw evening, every day (holidays can move draws off Mon/Thu). */
  EVENING_POLL: '*/10 16-23 * * *',
  /** Morning catch-up: also when a single-source draw becomes due (~12h after the draw). */
  MORNING_CATCH_UP: '0 6 * * *',
  /** Nightly: refresh the draws index, fill a few missing draws, prune check logs. */
  NIGHTLY_MAINTENANCE: '30 2 * * *',
} as const;
