export const LOTO = {
  MIN_NUMBER: 1,
  MAX_NUMBER: 42,
  /** Main numbers drawn per draw (plus one bonus number). */
  DRAWN_MAIN: 6,
  /** A line has 6 numbers, or 7–10 for a "system" line. */
  LINE_MIN: 6,
  LINE_MAX: 10,
} as const;

export const ZEED_DIGITS = 5;

/** Draws are broadcast at 19:30 Beirut time. */
export const DRAW_LOCAL_TIME = { hour: 19, minute: 30 } as const;

/** Regular draw days (0 = Sunday): Monday and Thursday. Holidays can move or skip draws. */
export const REGULAR_DRAW_WEEKDAYS: readonly number[] = [1, 4];
