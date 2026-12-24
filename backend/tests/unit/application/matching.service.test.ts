import { describe, expect, it } from 'vitest';
import type { CheckTicketInput } from '../../../src/application/dto/check-ticket.dto';
import { MatchingService } from '../../../src/application/services/matching.service';
import { loadConfig } from '../../../src/core/config';
import { AMOUNT_UNKNOWN_AR, SAFETY_FOOTER_AR } from '../../../src/domain/display-ar';
import { DRAW_2473, DRAW_2474, GOLDEN_TICKET, withoutSmallZeed } from '../../helpers/draws';

const service = new MatchingService(loadConfig({}));

const input = (overrides: Partial<CheckTicketInput> = {}): CheckTicketInput => ({
  lines: GOLDEN_TICKET.lines.map((l) => [...l]),
  zeed: GOLDEN_TICKET.zeed,
  ticketVerified: true,
  drawNumber: 2475,
  drawDate: '2026-12-14',
  draw: null,
  ...overrides,
});

describe('MatchingService', () => {
  it('before the draw: waiting banner with the draw day, numbers shown sorted, no result', () => {
    const out = service.check(input());
    expect(out.verdict).toBe('waiting');
    expect(out.result).toBeNull();
    expect(out.display.banner).toBe('السحب يوم الاثنين 14/12 الساعة 7:30 المسا — منبعتلك خبر لما تطلع النتيجة');
    expect(out.display.lines).toEqual([{ numbers: [7, 13, 21, 26, 33, 40], matched: [], bonusMatched: false, prizes: [] }]);
    expect(out.display.winningNumbers).toBeNull();
    expect(out.display.footer).toBe(SAFETY_FOOTER_AR);
  });

  it('unverified numbers are never checked, even when the draw is out', () => {
    const out = service.check(input({ ticketVerified: false, draw: { status: 'confirmed', result: DRAW_2474 } }));
    expect(out.verdict).toBe('needs_confirm');
    expect(out.result).toBeNull();
  });

  it('confirmed draw, no win: "didn\'t win" with the matched balls and the winning numbers', () => {
    const out = service.check(input({ drawNumber: 2474, draw: { status: 'confirmed', result: DRAW_2474 } }));
    expect(out.verdict).toBe('not_won');
    expect(out.display.banner).toBe('ما ربحت هالمرة');
    expect(out.display.lines[0]?.matched).toEqual([7, 13]);
    expect(out.display.zeed).toBe('زيد: ما في ربح');
    expect(out.display.zeedResult).toEqual({ wonDigits: 0, prizes: [] });
    expect(out.display.total).toBeNull();
    expect(out.display.winningNumbers).toEqual({ main: [1, 6, 7, 13, 37, 41], bonus: 31, zeed: '49225' });
    expect(out.display.footer).toBe(SAFETY_FOOTER_AR);
  });

  it('single-source draw, no win: says "not confirmed yet", never "didn\'t win"', () => {
    const out = service.check(input({ drawNumber: 2474, draw: { status: 'single_source', result: DRAW_2474 } }));
    expect(out.verdict).toBe('unconfirmed');
    expect(out.display.banner).not.toContain('ما ربحت');
  });

  it('a win: tier label, amounts, Zeed and approximate USD', () => {
    const out = service.check(
      input({
        lines: [[1, 2, 4, 11, 20, 21]], // 4 numbers of 2473 → 2,244,605
        zeed: '00342', // last 3 digits of 67342 → 800,000
        drawNumber: 2473,
        draw: { status: 'confirmed', result: DRAW_2473 },
      }),
    );
    expect(out.verdict).toBe('won');
    expect(out.display.banner).toBe('مبروك! ربحت');
    expect(out.display.lines[0]?.prizes).toEqual([{ tier: 'T4', label: '4 أرقام', count: 1, amount: '2,244,605 ل.ل.' }]);
    expect(out.display.zeed).toBe('زيد: آخر 3 أرقام ✓');
    expect(out.display.zeedResult).toEqual({ wonDigits: 3, prizes: [{ label: 'آخر 3 أرقام', amount: '800,000 ل.ل.' }] });
    expect(out.display.total).toBe('3,044,605 ل.ل.');
    expect(out.display.totalUsdApprox).toBe('≈ $34');
  });

  it('the same Zeed win pays what its own draw lists: half in 2473, full in 2474', () => {
    const lastTwo = (draw: typeof DRAW_2473) =>
      service.check(
        input({
          lines: [[2, 3, 5, 8, 9, 10]],
          zeed: `111${draw.numbers.zeed.slice(3)}`,
          drawNumber: draw.drawNumber,
          draw: { status: 'confirmed', result: draw },
        }),
      ).display;
    expect(lastTwo(DRAW_2473)).toMatchObject({ zeedResult: { prizes: [{ amount: '80,000 ل.ل.' }] }, total: '80,000 ل.ل.' });
    expect(lastTwo(DRAW_2474)).toMatchObject({ zeedResult: { prizes: [{ amount: '160,000 ل.ل.' }] }, total: '160,000 ل.ل.' });
  });

  it.each([
    ['17342', 'آخر 4 أرقام'],
    ['00342', 'آخر 3 أرقام'],
    ['11142', 'آخر رقمين'],
  ])('a Zeed win (%s) whose amount was not read for the draw: no amount and no total, never a guess', (zeed, label) => {
    const out = service.check(
      input({
        lines: [[1, 2, 4, 11, 20, 21]], // 4 numbers of 2473: this amount is known
        zeed,
        drawNumber: 2473,
        draw: { status: 'confirmed', result: withoutSmallZeed(DRAW_2473) },
      }),
    );
    expect(out.verdict).toBe('won');
    expect(out.display.lines[0]?.prizes[0]?.amount).toBe('2,244,605 ل.ل.');
    expect(out.display.zeedResult?.prizes).toEqual([{ label, amount: AMOUNT_UNKNOWN_AR }]);
    expect(out.display.total).toBe(AMOUNT_UNKNOWN_AR);
    expect(out.display.totalUsdApprox).toBeNull();
  });

  it('a win whose amount the results page didn\'t list: tells him to confirm at the sales point', () => {
    const out = service.check(
      input({
        lines: [[4, 11, 20, 21, 22, 30, 32]], // system line: jackpot ×1 (no amount listed) + T2 ×6
        zeed: null,
        drawNumber: 2473,
        draw: { status: 'confirmed', result: DRAW_2473 },
      }),
    );
    expect(out.verdict).toBe('won');
    expect(out.display.lines[0]?.prizes.map((p) => [p.tier, p.count, p.amount])).toEqual([
      ['T1', 1, AMOUNT_UNKNOWN_AR],
      ['T2', 6, '39,244,128,000 ل.ل.'],
    ]);
    expect(out.display.total).toBe(AMOUNT_UNKNOWN_AR);
    expect(out.display.totalUsdApprox).toBeNull();
  });

  it('follows the Zeed cumulative setting', () => {
    const cumulative = new MatchingService(loadConfig({ ZEED_CUMULATIVE: 'true' }));
    const out = cumulative.check(
      input({
        lines: [[1, 2, 3, 5, 6, 7]],
        zeed: '17342', // last 4 digits
        drawNumber: 2473,
        draw: { status: 'confirmed', result: DRAW_2473 },
      }),
    );
    expect(out.result?.zeed?.tiersPaid).toEqual([4, 3, 2]);
    expect(out.display.total).toBe('10,880,000 ل.ل.');
  });
});
