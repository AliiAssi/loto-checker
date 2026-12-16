import { DRAW_LOCAL_TIME, REGULAR_DRAW_WEEKDAYS } from './constants';
import { DomainError } from './errors';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export const BEIRUT_STANDARD_OFFSET_MIN = 120; // UTC+2
export const BEIRUT_SUMMER_OFFSET_MIN = 180; // UTC+3

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Milliseconds at UTC midnight of a YYYY-MM-DD date. Throws on malformed or impossible dates. */
function dateToUtcMs(date: string): number {
  const match = DATE_PATTERN.exec(date);
  if (match) {
    const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const ms = Date.UTC(y, m - 1, d);
    const back = new Date(ms);
    if (back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d) return ms;
  }
  throw new DomainError('invalid_date', `expected a real date as YYYY-MM-DD, got "${date}"`);
}

function utcMsToDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isValidDate(date: string): boolean {
  try {
    dateToUtcMs(date);
    return true;
  } catch {
    return false;
  }
}

export function addDays(date: string, days: number): string {
  return utcMsToDate(dateToUtcMs(date) + days * DAY_MS);
}

/** Calendar months later, clamped to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const d = new Date(dateToUtcMs(date));
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return utcMsToDate(target.getTime());
}

/** The Beirut calendar date at an instant (daily limits reset at Beirut midnight). */
export function beirutDay(instant: Date): string {
  return toBeirutLocal(instant).date;
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  return new Date(dateToUtcMs(date)).getUTCDay();
}

function lastSundayOfMonth(year: number, month0: number): number {
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0));
  return lastDay.getUTCDate() - lastDay.getUTCDay();
}

/**
 * Beirut's UTC offset at an instant. Lebanon uses summer time (UTC+3) from 00:00 local on
 * the last Sunday of March until 00:00 local on the last Sunday of October; otherwise UTC+2.
 */
export function beirutOffsetMinutes(instant: Date): number {
  const ms = instant.getTime();
  const year = instant.getUTCFullYear(); // around New Year both years are deep in winter time
  const start = Date.UTC(year, 2, lastSundayOfMonth(year, 2)) - BEIRUT_STANDARD_OFFSET_MIN * MINUTE_MS;
  const end = Date.UTC(year, 9, lastSundayOfMonth(year, 9)) - BEIRUT_SUMMER_OFFSET_MIN * MINUTE_MS;
  return ms >= start && ms < end ? BEIRUT_SUMMER_OFFSET_MIN : BEIRUT_STANDARD_OFFSET_MIN;
}

export interface LocalDateTime {
  date: string;
  hour: number;
  minute: number;
}

export function toBeirutLocal(instant: Date): LocalDateTime {
  const local = new Date(instant.getTime() + beirutOffsetMinutes(instant) * MINUTE_MS);
  return { date: utcMsToDate(local.getTime()), hour: local.getUTCHours(), minute: local.getUTCMinutes() };
}

/** The UTC instant of a Beirut wall-clock time. Repeated autumn times resolve to the first one. */
export function beirutLocalToUtc(date: string, hour: number, minute: number): Date {
  const wallMs = dateToUtcMs(date) + (hour * 60 + minute) * MINUTE_MS;
  for (const offset of [BEIRUT_SUMMER_OFFSET_MIN, BEIRUT_STANDARD_OFFSET_MIN]) {
    const candidate = new Date(wallMs - offset * MINUTE_MS);
    if (beirutOffsetMinutes(candidate) === offset) return candidate;
  }
  // Only reached for the hour skipped when clocks jump forward in spring.
  return new Date(wallMs - BEIRUT_STANDARD_OFFSET_MIN * MINUTE_MS);
}

/** When a draw on this Beirut date is broadcast, in UTC (19:30 Beirut). */
export function drawInstantUtc(drawDate: string): Date {
  return beirutLocalToUtc(drawDate, DRAW_LOCAL_TIME.hour, DRAW_LOCAL_TIME.minute);
}

export function isRegularDrawDay(date: string): boolean {
  return REGULAR_DRAW_WEEKDAYS.includes(weekdayOf(date));
}

/** The next regular (Mon/Thu) draw day on or after `date` (or strictly after it). */
export function nextRegularDrawDate(date: string, inclusive = true): string {
  let day = inclusive ? date : addDays(date, 1);
  while (!isRegularDrawDay(day)) day = addDays(day, 1);
  return day;
}

/** The previous regular (Mon/Thu) draw day strictly before `date`. */
export function previousRegularDrawDate(date: string): string {
  let day = addDays(date, -1);
  while (!isRegularDrawDay(day)) day = addDays(day, -1);
  return day;
}

export interface DrawEntry {
  number: number;
  date: string;
}

export interface ExpectedDraw extends DrawEntry {
  /** True when the date was worked out from the Mon/Thu pattern, not read from the draws index. */
  predicted: boolean;
}

/**
 * Draw number ↔ date, built from the draws index. Draws are usually on Monday and Thursday,
 * but holidays skip or move them (2026 had an 11-day gap and two Tuesday draws), so known
 * entries always win and the Mon/Thu pattern is only used to predict unknown ones.
 */
export class DrawCalendar {
  private readonly sorted: DrawEntry[];
  private readonly byNumber = new Map<number, string>();
  private readonly byDate = new Map<string, number>();

  constructor(entries: Iterable<DrawEntry>) {
    const unique = new Map<number, string>();
    for (const { number, date } of entries) {
      if (!Number.isInteger(number) || number <= 0) {
        throw new DomainError('calendar_inconsistent', `bad draw number ${number}`);
      }
      dateToUtcMs(date);
      const existing = unique.get(number);
      if (existing !== undefined && existing !== date) {
        throw new DomainError('calendar_inconsistent', `draw ${number} has two dates: ${existing} and ${date}`);
      }
      unique.set(number, date);
    }
    this.sorted = [...unique].map(([number, date]) => ({ number, date })).sort((a, b) => a.number - b.number);
    for (let i = 1; i < this.sorted.length; i++) {
      const prev = this.sorted[i - 1] as DrawEntry;
      const cur = this.sorted[i] as DrawEntry;
      if (cur.date <= prev.date) {
        throw new DomainError(
          'calendar_inconsistent',
          `draw ${cur.number} (${cur.date}) is not after draw ${prev.number} (${prev.date})`,
        );
      }
    }
    for (const entry of this.sorted) {
      this.byNumber.set(entry.number, entry.date);
      this.byDate.set(entry.date, entry.number);
    }
  }

  get size(): number {
    return this.sorted.length;
  }

  latest(): DrawEntry | undefined {
    return this.sorted.at(-1);
  }

  dateOf(drawNumber: number): string | undefined {
    return this.byNumber.get(drawNumber);
  }

  numberOn(date: string): number | undefined {
    return this.byDate.get(date);
  }

  /** The known date of a draw, or a prediction from the nearest known draw. */
  expectedDate(drawNumber: number): ExpectedDraw | undefined {
    const known = this.byNumber.get(drawNumber);
    if (known !== undefined) return { number: drawNumber, date: known, predicted: false };
    const first = this.sorted[0];
    if (!first) return undefined;

    if (drawNumber < first.number) {
      let date = first.date;
      for (let n = first.number; n > drawNumber; n--) date = previousRegularDrawDate(date);
      return { number: drawNumber, date, predicted: true };
    }
    let base = first;
    for (const entry of this.sorted) {
      if (entry.number < drawNumber) base = entry;
      else break;
    }
    let date = base.date;
    for (let n = base.number; n < drawNumber; n++) date = nextRegularDrawDate(date, false);
    return { number: drawNumber, date, predicted: true };
  }

  /** The first draw on or after a date (e.g. the draw a ticket sold that day is for). */
  firstDrawOnOrAfter(date: string): ExpectedDraw | undefined {
    dateToUtcMs(date);
    const known = this.sorted.find((entry) => entry.date >= date);
    if (known) return { ...known, predicted: false };
    const latest = this.latest();
    if (!latest) return undefined;
    let number = latest.number;
    let drawDate = latest.date;
    while (drawDate < date) {
      drawDate = nextRegularDrawDate(drawDate, false);
      number++;
    }
    return { number, date: drawDate, predicted: true };
  }
}
