import { describe, expect, it } from 'vitest';
import { ticketHeadline } from '../../../src/application/services/ticket-headline';
import { AMOUNT_UNKNOWN_AR, drawTitleAr } from '../../../src/domain/display-ar';
import type { Verdict } from '../../../src/enums/verdict';
import type { TicketResult } from '../../../src/infrastructure/models/ticket.model';

const result = (drawNumber: number, verdict: Verdict, totalLbp: number | null = 0): TicketResult =>
  ({ drawNumber, verdict, won: verdict === 'won' || verdict === 'won_unconfirmed', totalLbp, totalKnown: totalLbp !== null }) as TicketResult;

const headline = (draws: number[], results: TicketResult[], verified = true) =>
  ticketHeadline({ verified, draws, results, dateOf: (n) => (n === 2476 ? '2026-12-17' : null), usdRate: 89_500 });

describe('ticketHeadline', () => {
  it('never says "didn\'t win" while a draw is still to come', () => {
    const h = headline([2475, 2476], [result(2475, 'not_won')]);
    expect(h).toMatchObject({ verdict: 'waiting', label: 'ناطر السحب' });
    expect(h.details).toEqual(['السحب يوم الخميس 17/12', 'الساعة 7:30 المسا']);
  });

  it('never says "didn\'t win" while a result is not confirmed', () => {
    expect(headline([2473, 2474], [result(2473, 'unconfirmed'), result(2474, 'not_won')]).verdict).toBe('unconfirmed');
  });

  it('says "didn\'t win" once every draw is confirmed without a win', () => {
    expect(headline([2473, 2474], [result(2473, 'not_won'), result(2474, 'not_won')])).toMatchObject({ verdict: 'not_won', amount: null });
  });

  it('adds up the wins of several draws and says how many are left', () => {
    const h = headline([2473, 2474, 2475], [result(2473, 'won', 400_000), result(2474, 'won', 2_678_200)]);
    expect(h).toMatchObject({ verdict: 'won', amount: '3,078,200 ل.ل.', label: 'ربحت 3,078,200 ل.ل.', amountUsdApprox: '≈ $34' });
    expect(h.details).toEqual(['بسحبين من 3', 'ولسا ناطرين باقي السحوبات']);
  });

  it('counts only confirmed wins when some are confirmed', () => {
    const h = headline([2473, 2474], [result(2473, 'won', 400_000), result(2474, 'won_unconfirmed', 9_000_000)]);
    expect(h).toMatchObject({ verdict: 'won', amount: '400,000 ل.ل.' });
  });

  it('an unconfirmed win says so, and its history label has no amount', () => {
    const h = headline([2474], [result(2474, 'won_unconfirmed', 2_678_200)]);
    expect(h).toMatchObject({ verdict: 'won_unconfirmed', label: 'شكلك ربحت — غير مؤكد', details: ['بس النتيجة غير مؤكدة بعد'] });
  });

  it('a win with an unknown amount points to the sales point instead of a wrong total', () => {
    expect(headline([2474], [result(2474, 'won', null)])).toMatchObject({ label: 'ربحت', amount: AMOUNT_UNKNOWN_AR, amountUsdApprox: null });
  });

  it('asks to check the numbers first when the ticket is not verified', () => {
    expect(headline([2474], [], false).verdict).toBe('needs_confirm');
  });
});

describe('drawTitleAr', () => {
  it('names one draw, two draws or a range', () => {
    expect(drawTitleAr(2474, 2474)).toBe('سحب 2474');
    expect(drawTitleAr(2473, 2474)).toBe('سحب 2473 و 2474');
    expect(drawTitleAr(2473, 2476)).toBe('سحب 2473 لـ 2476');
    expect(drawTitleAr(null, null)).toBe('سحب ؟');
  });
});
