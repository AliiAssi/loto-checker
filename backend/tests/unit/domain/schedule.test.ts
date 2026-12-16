import { describe, expect, it } from 'vitest';
import {
  DrawCalendar,
  addDays,
  beirutLocalToUtc,
  beirutOffsetMinutes,
  drawInstantUtc,
  isRegularDrawDay,
  isValidDate,
  nextRegularDrawDate,
  previousRegularDrawDate,
  toBeirutLocal,
  weekdayOf,
} from '../../../src/domain/schedule';
import { CALENDAR_2026 } from '../../helpers/draws';

const at = (iso: string) => new Date(iso);

describe('Beirut summer time boundaries', () => {
  // 2026: last Sunday of March = 29th, of October = 25th. 2027: 28 March, 31 October.
  it.each([
    ['2026-03-28T21:59:59Z', 120], // Sat 23:59:59 local, still winter
    ['2026-03-28T22:00:00Z', 180], // Sun 00:00 local → clocks jump to 01:00
    ['2026-07-01T12:00:00Z', 180],
    ['2026-10-24T20:59:59Z', 180], // Sat 23:59:59 summer time
    ['2026-10-24T21:00:00Z', 120], // Sun 00:00 summer → back to Sat 23:00
    ['2026-12-14T17:30:00Z', 120],
    ['2027-03-27T21:59:59Z', 120],
    ['2027-03-27T22:00:00Z', 180],
    ['2027-10-30T20:59:59Z', 180],
    ['2027-10-30T21:00:00Z', 120],
    ['2026-01-01T00:00:00Z', 120],
    ['2026-12-31T23:59:59Z', 120],
  ])('%s → UTC+%i min', (iso, offset) => {
    expect(beirutOffsetMinutes(at(iso))).toBe(offset);
  });

  it('matches the IANA Asia/Beirut zone every 3 hours from 2025 to 2028 (and every 15 min near switches)', () => {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Beirut', timeZoneName: 'longOffset' });
    const ianaOffset = (d: Date) => {
      const name = fmt.formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
      const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
      if (!m) throw new Error(`unexpected zone name ${name}`);
      return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
    };
    const mismatches: string[] = [];
    const check = (ms: number) => {
      const d = new Date(ms);
      if (beirutOffsetMinutes(d) !== ianaOffset(d)) mismatches.push(d.toISOString());
    };
    for (let ms = Date.UTC(2025, 0, 1); ms < Date.UTC(2029, 0, 1); ms += 3 * 3_600_000) check(ms);
    for (const iso of ['2026-03-28T22:00:00Z', '2026-10-24T21:00:00Z', '2027-03-27T22:00:00Z', '2027-10-30T21:00:00Z']) {
      const t = Date.parse(iso);
      for (let ms = t - 3_600_000; ms <= t + 3_600_000; ms += 15 * 60_000) check(ms);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('draw times in UTC (the cron schedule depends on these)', () => {
  it.each([
    ['2026-03-26', '2026-03-26T17:30:00.000Z'], // Thu before summer time: UTC+2
    ['2026-03-30', '2026-03-30T16:30:00.000Z'], // Mon after: UTC+3
    ['2026-10-22', '2026-10-22T16:30:00.000Z'], // Thu, still summer
    ['2026-10-26', '2026-10-26T17:30:00.000Z'], // Mon, winter again
    ['2026-12-14', '2026-12-14T17:30:00.000Z'], // draw 2475
  ])('draw on %s → %s', (date, iso) => {
    expect(drawInstantUtc(date).toISOString()).toBe(iso);
  });

  it('round-trips local ↔ UTC', () => {
    expect(toBeirutLocal(at('2026-12-14T17:30:00Z'))).toEqual({ date: '2026-12-14', hour: 19, minute: 30 });
    expect(toBeirutLocal(at('2026-07-13T16:30:00Z'))).toEqual({ date: '2026-07-13', hour: 19, minute: 30 });
    expect(toBeirutLocal(at('2026-12-14T22:30:00Z'))).toEqual({ date: '2026-12-15', hour: 0, minute: 30 });
  });

  it('a repeated autumn time resolves to its first occurrence; a skipped spring time moves forward', () => {
    expect(beirutLocalToUtc('2026-10-24', 23, 30).toISOString()).toBe('2026-10-24T20:30:00.000Z');
    expect(beirutLocalToUtc('2026-03-29', 0, 30).toISOString()).toBe('2026-03-28T22:30:00.000Z');
  });
});

describe('dates and regular draw days', () => {
  it('knows the weekday', () => {
    expect(weekdayOf('2026-12-14')).toBe(1); // Monday
    expect(weekdayOf('2026-12-10')).toBe(4); // Thursday
    expect(weekdayOf('2026-04-07')).toBe(2); // Tuesday (a holiday draw)
  });

  it('finds regular Mon/Thu draw days', () => {
    expect(isRegularDrawDay('2026-12-14')).toBe(true);
    expect(isRegularDrawDay('2026-12-15')).toBe(false);
    expect(nextRegularDrawDate('2026-12-11')).toBe('2026-12-14');
    expect(nextRegularDrawDate('2026-12-14')).toBe('2026-12-14');
    expect(nextRegularDrawDate('2026-12-14', false)).toBe('2026-12-17');
    expect(previousRegularDrawDate('2026-12-14')).toBe('2026-12-10');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it.each(['2026-02-30', '14/12/2026', '2026-13-01', ''])('rejects the bad date %j', (bad) => {
    expect(isValidDate(bad)).toBe(false);
    expect(() => weekdayOf(bad)).toThrow(/date/);
  });
});

describe('DrawCalendar (draw number ↔ date)', () => {
  const cal = new DrawCalendar(CALENDAR_2026);

  it('uses known dates, even for off-day draws', () => {
    expect(cal.dateOf(2404)).toBe('2026-04-07');
    expect(cal.expectedDate(2405)).toEqual({ number: 2405, date: '2026-04-14', predicted: false });
    expect(cal.numberOn('2026-12-10')).toBe(2474);
    expect(cal.latest()).toEqual({ number: 2474, date: '2026-12-10' });
  });

  it('predicts upcoming draws from the Mon/Thu pattern', () => {
    expect(cal.expectedDate(2475)).toEqual({ number: 2475, date: '2026-12-14', predicted: true });
    expect(cal.expectedDate(2476)).toEqual({ number: 2476, date: '2026-12-17', predicted: true });
  });

  it('predicts draws missing from the index from the nearest earlier known draw', () => {
    // 2399 isn't in the slice; the nearest earlier known draw is 2398 on Mon 16 March.
    expect(cal.expectedDate(2399)).toEqual({ number: 2399, date: '2026-03-19', predicted: true });
  });

  it('predicts backwards before the first known draw', () => {
    expect(cal.expectedDate(2395)).toEqual({ number: 2395, date: '2026-02-23', predicted: true });
  });

  it('finds the first draw on or after a sale date', () => {
    expect(cal.firstDrawOnOrAfter('2026-12-08')).toEqual({ number: 2474, date: '2026-12-10', predicted: false });
    expect(cal.firstDrawOnOrAfter('2026-12-14')).toEqual({ number: 2475, date: '2026-12-14', predicted: true });
    expect(cal.firstDrawOnOrAfter('2026-12-15')).toEqual({ number: 2476, date: '2026-12-17', predicted: true });
  });

  it('rejects an inconsistent index', () => {
    expect(
      () =>
        new DrawCalendar([
          { number: 2474, date: '2026-12-10' },
          { number: 2474, date: '2026-12-11' },
        ]),
    ).toThrow(/two dates/);
    expect(
      () =>
        new DrawCalendar([
          { number: 2473, date: '2026-12-10' },
          { number: 2474, date: '2026-12-07' },
        ]),
    ).toThrow(/not after/);
  });

  it('an empty calendar predicts nothing', () => {
    const empty = new DrawCalendar([]);
    expect(empty.expectedDate(2475)).toBeUndefined();
    expect(empty.firstDrawOnOrAfter('2026-12-14')).toBeUndefined();
  });
});
