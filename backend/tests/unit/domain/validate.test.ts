import { describe, expect, it } from 'vitest';
import { DrawCalendar } from '../../../src/domain/schedule';
import { validateLine, validateTicket, type TicketFields, type ValidationContext } from '../../../src/domain/validate';
import { CALENDAR_2026, GOLDEN_TICKET } from '../../helpers/draws';

const CTX: ValidationContext = {
  calendar: new DrawCalendar(CALENDAR_2026),
  windowBehind: 60,
  windowAhead: 20,
  maxDrawsPerTicket: 20,
  knownFlags: ['NON'],
};

const golden = (): TicketFields => ({
  drawNumber: GOLDEN_TICKET.drawNumber,
  salesPoint: GOLDEN_TICKET.salesPoint,
  drawDate: GOLDEN_TICKET.drawDate,
  saleDate: GOLDEN_TICKET.saleDate,
  drawRange: null,
  lines: GOLDEN_TICKET.lines.map((l) => [...l]),
  zeed: GOLDEN_TICKET.zeed,
  flags: [...GOLDEN_TICKET.flags],
});

const codes = (t: TicketFields) => validateTicket(t, CTX).map((i) => `${i.field}:${i.code}`);

describe('validateLine', () => {
  it.each([
    [[7, 13, 21, 26, 33, 40], []],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], []],
    [[7, 13, 21, 26, 33, 43], ['lines[0][5]:out_of_range']],
    [[0, 13, 21, 26, 33, 40], ['lines[0][0]:out_of_range']],
    [[7, 13, 21, 26, 33, 33], ['lines[0][5]:duplicate_number']],
    [[7, 13, 21, 26, 33], ['lines[0]:line_too_short']],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], ['lines[0]:line_too_long']],
    [[7, 13, 21.5, 26, 33, 40], ['lines[0][2]:not_integer']],
  ])('%j → %j', (line, expected) => {
    expect(validateLine(line, 0).map((i) => `${i.field}:${i.code}`)).toEqual(expected);
  });
});

describe('validateTicket', () => {
  it('the golden ticket passes every check', () => {
    expect(validateTicket(golden(), CTX)).toEqual([]);
  });

  it('flags a swap of the draw number and sales point', () => {
    const t = { ...golden(), drawNumber: 2500, salesPoint: 2475 };
    expect(codes(t)).toEqual(['draw_number:draw_out_of_window', 'draw_date:draw_date_mismatch']);
  });

  it('flags a draw number equal to the sales point', () => {
    const t = { ...golden(), salesPoint: 2475 };
    expect(codes(t)).toEqual(['draw_number:draw_equals_sales_point', 'sales_point:draw_equals_sales_point']);
  });

  it('flags a printed draw date that disagrees with the draws index', () => {
    const t = { ...golden(), drawNumber: 2474, drawDate: '2026-12-11', saleDate: '2026-12-09' };
    const issues = validateTicket(t, CTX);
    expect(issues).toEqual([
      { field: 'draw_date', code: 'draw_date_mismatch', detail: 'draw 2474 is listed on 2026-12-10' },
    ]);
  });

  it('flags a ticket sold after its draw', () => {
    expect(codes({ ...golden(), saleDate: '2026-12-15' })).toEqual(['sale_date:sold_after_draw']);
  });

  it('flags a missing draw number and a malformed Zeed', () => {
    expect(codes({ ...golden(), drawNumber: null, zeed: '3667' })).toEqual([
      'zeed:zeed_format',
      'draw_number:missing',
    ]);
  });

  it('accepts a ticket without Zeed', () => {
    expect(codes({ ...golden(), zeed: null })).toEqual([]);
  });

  it('flags a ticket with no lines', () => {
    expect(codes({ ...golden(), lines: [] })).toEqual(['lines:no_lines']);
  });

  it('checks every line', () => {
    expect(codes({ ...golden(), lines: [[7, 13, 21, 26, 33, 40], [1, 2, 3, 4, 5, 5]] })).toEqual([
      'lines[1][5]:duplicate_number',
    ]);
  });

  it.each([
    [{ from: 2475, to: 2478 }, []],
    [{ from: 2474, to: 2478 }, ['draw_range:draw_range_invalid']], // must start at the ticket's draw
    [{ from: 2475, to: 2474 }, ['draw_range:draw_range_invalid']],
    [{ from: 2475, to: 2500 }, ['draw_range:draw_range_invalid']], // more than 20 draws
  ])('multi-draw range %j → %j', (drawRange, expected) => {
    expect(codes({ ...golden(), drawRange })).toEqual(expected);
  });

  it('accepts known words after the serial (any case) and flags new ones', () => {
    expect(codes({ ...golden(), flags: ['non'] })).toEqual([]);
    expect(validateTicket({ ...golden(), flags: ['OUI'] }, CTX)).toEqual([
      { field: 'ticket_flags', code: 'unknown_flag', detail: 'OUI' },
    ]);
  });

  it('accepts old tickets within the window and flags older ones', () => {
    const old = { ...golden(), drawNumber: 2414, drawDate: null, saleDate: null };
    expect(codes(old)).toEqual([]);
    expect(codes({ ...old, drawNumber: 2413 })).toEqual(['draw_number:draw_out_of_window']);
  });
});
