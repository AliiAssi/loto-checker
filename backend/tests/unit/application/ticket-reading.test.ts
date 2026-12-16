import { describe, expect, it } from 'vitest';
import { differingCells, disagreements, linesKey, voteReadings } from '../../../src/application/services/reading-vote';
import { normalizeReading, toIsoDate } from '../../../src/application/services/ticket-reading.normalizer';
import type { TicketReading } from '../../../src/application/dto/ticket-reading.dto';
import { golden } from '../../helpers/vision';

const norm = (raw: unknown): TicketReading => {
  const r = normalizeReading(raw);
  if (!r.ok) throw new Error(r.error);
  return r.reading;
};

describe('normalizeReading', () => {
  it('normalizes the golden answer: lines sorted ascending, flags upper-case', () => {
    expect(norm(golden())).toEqual({
      isLotoTicket: true,
      legible: true,
      drawNumber: 2475,
      salesPoint: 2500,
      drawDate: '2026-12-14',
      saleDate: '2026-12-14',
      drawRange: null,
      lines: [[7, 13, 21, 26, 33, 40]],
      zeed: '36679',
      serial: '03356 0092215 - 31136351 19',
      flags: ['NON'],
      modelUncertain: [],
      notes: '',
    });
  });

  it('accepts numbers written as strings and a line written as one string', () => {
    const r = norm(golden({ draw_number: '2475', lines: [['40', '33', '26', '21', '13', '07'], '12 09 05 04 02 01 -'] }));
    expect(r.drawNumber).toBe(2475);
    expect(r.lines).toEqual([
      [7, 13, 21, 26, 33, 40],
      [1, 2, 4, 5, 9, 12],
    ]);
  });

  it.each([
    ['2026-12-14', '2026-12-14'],
    ['Lundi 14/12/26', '2026-12-14'],
    ['14/12/2026', '2026-12-14'],
    ['4-1-27', '2027-01-04'],
    ['31/02/26', null],
    ['tomorrow', null],
    [null, null],
  ])('date %j → %j', (input, expected) => {
    expect(toIsoDate(input)).toBe(expected);
  });

  it('keeps Zeed as 5 digits; a numeric Zeed is padded but flagged as uncertain', () => {
    expect(norm(golden({ zeed: '36 679' })).zeed).toBe('36679');
    const numeric = norm(golden({ zeed: 6679 }));
    expect(numeric.zeed).toBe('06679');
    expect(numeric.modelUncertain).toContain('zeed');
    expect(norm(golden({ zeed: null })).zeed).toBeNull();
  });

  it('turns a draw count into a range, and drops a one-draw "range"', () => {
    expect(norm(golden({ draw_range: { count: 4 } })).drawRange).toEqual({ from: 2475, to: 2478 });
    expect(norm(golden({ draw_range: { from: 2475, to: 2475 } })).drawRange).toBeNull();
    expect(norm(golden({ draw_range: 'weird' })).drawRange).toBeNull();
  });

  it('accepts a flag written as a plain string', () => {
    expect(norm(golden({ ticket_flags: ' non ' })).flags).toEqual(['NON']);
  });

  it.each([
    [{ ...golden(), lines: [['forty']] }],
    [{ ...golden(), draw_number: 'twenty' }],
    [{ ...golden(), is_loto_ticket: 'maybe' }],
    ['not an object'],
  ])('rejects an answer it cannot trust: %j', (raw) => {
    expect(normalizeReading(raw).ok).toBe(false);
  });
});

describe('comparing and voting', () => {
  const a = norm(golden());
  const typo = norm(golden({ lines: [[40, 33, 28, 21, 13, 7]] })); // 26 read as 28
  const otherZeed = norm(golden({ zeed: '36670' }));

  it('line order on the ticket does not matter for comparison', () => {
    expect(linesKey([[3, 2, 1], [6, 5, 4]])).toBe(linesKey([[4, 5, 6], [1, 2, 3]]));
  });

  it('lists the fields two readings disagree on', () => {
    expect(disagreements(a, a)).toEqual([]);
    expect(disagreements(a, typo)).toEqual(['lines']);
    expect(disagreements(a, otherZeed)).toEqual(['zeed']);
  });

  it('pinpoints the cell that differs', () => {
    expect(differingCells(typo.lines, [a.lines])).toEqual(['lines[0][3]']); // 28 at index 3 of [7,13,21,28,33,40]
  });

  it('two agreeing readings: nothing uncertain', () => {
    expect(voteReadings([a, a]).uncertain).toEqual([]);
  });

  it('two disagreeing readings: keeps the first, marks the field', () => {
    const { reading, uncertain } = voteReadings([a, otherZeed]);
    expect(reading.zeed).toBe('36679');
    expect(uncertain).toEqual(['zeed']);
  });

  it('three readings: the majority wins', () => {
    const { reading, uncertain } = voteReadings([typo, a, a]);
    expect(reading.lines).toEqual(a.lines);
    expect(uncertain).toEqual([]);
  });

  it('three readings with no majority on a cell: that cell is highlighted', () => {
    const typo2 = norm(golden({ lines: [[40, 33, 29, 21, 13, 7]] }));
    const { uncertain } = voteReadings([a, typo, typo2]);
    expect(uncertain).toEqual(['lines[0][3]']);
  });
});
