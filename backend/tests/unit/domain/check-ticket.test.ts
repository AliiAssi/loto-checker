import { describe, expect, it } from 'vitest';
import { checkTicket } from '../../../src/domain/check-ticket';
import type { RulesConfig } from '../../../src/domain/types';
import { verdictFor } from '../../../src/domain/verdict';
import { DRAW_2473, DRAW_2474, GOLDEN_TICKET, withoutSmallZeed } from '../../helpers/draws';

const RULES: RulesConfig = { systemPayout: 'all_combinations', zeedCumulative: false };

describe('checkTicket', () => {
  it('golden ticket lines vs draw 2474: two numbers matched, no prize', () => {
    const r = checkTicket({ lines: GOLDEN_TICKET.lines, zeed: GOLDEN_TICKET.zeed }, DRAW_2474, RULES);
    expect(r.lines[0]?.numbers).toEqual([7, 13, 21, 26, 33, 40]);
    expect(r.lines[0]?.matchedMain).toEqual([7, 13]);
    expect(r.zeed).toMatchObject({ matchedDigits: 0, tiersPaid: [] }); // 36679 vs 49225
    expect(r.won).toBe(false);
    expect(r.totalLbp).toBe(0);
    expect(r.totalKnown).toBe(true);
  });

  it('adds up several lines and the Zeed prize', () => {
    const r = checkTicket(
      {
        lines: [
          [4, 11, 20, 21, 22, 32], // 5 + bonus → T2
          [4, 11, 20, 1, 2, 3], // 3 → T5
          [1, 2, 3, 5, 6, 7], // nothing
        ],
        zeed: '99342', // last 3 digits of 67342 → 800,000
      },
      DRAW_2473,
      RULES,
    );
    expect(r.lines.map((l) => l.bestTier)).toEqual(['T2', 'T5', null]);
    expect(r.tierCounts).toEqual({ T1: 0, T2: 1, T3: 0, T4: 0, T5: 1 });
    expect(r.lotoAmountLbp).toBe(6_540_688_000 + 400_000);
    expect(r.zeed?.amountLbp).toBe(800_000);
    expect(r.totalLbp).toBe(6_540_688_000 + 400_000 + 800_000);
    expect(r.won).toBe(true);
    expect(r.totalKnown).toBe(true);
  });

  it('a Zeed-only win is still a win', () => {
    const r = checkTicket({ lines: [[1, 2, 3, 5, 6, 7]], zeed: '00042' }, DRAW_2473, RULES);
    expect(r.won).toBe(true);
    expect(r.zeed?.tiersPaid).toEqual([2]);
    expect(r.totalLbp).toBe(80_000);
  });

  it('a Zeed win whose amount was not read is a win with an unknown total', () => {
    const r = checkTicket({ lines: [[4, 11, 20, 1, 2, 3]], zeed: '00042' }, withoutSmallZeed(DRAW_2473), RULES);
    expect(r.won).toBe(true);
    expect(r.lotoAmountLbp).toBe(400_000);
    expect(r.totalKnown).toBe(false);
  });

  it('a jackpot with no listed amount is a win with an unknown total, never 0', () => {
    // 7-number system line holding all 6 + bonus: T1 ×1 (no amount listed) and T2 ×6.
    const r = checkTicket({ lines: [[4, 11, 20, 21, 22, 30, 32]], zeed: null }, DRAW_2473, RULES);
    expect(r.tierCounts).toEqual({ T1: 1, T2: 6, T3: 0, T4: 0, T5: 0 });
    expect(r.won).toBe(true);
    expect(r.totalKnown).toBe(false);
  });

  it('respects the best_combination_only option for system lines', () => {
    const r = checkTicket({ lines: [[4, 11, 20, 21, 22, 1, 2, 3, 5]], zeed: null }, DRAW_2473, {
      ...RULES,
      systemPayout: 'best_combination_only',
    });
    expect(r.tierCounts).toEqual({ T1: 0, T2: 0, T3: 1, T4: 0, T5: 0 });
    expect(r.totalLbp).toBe(105_777_000);
  });

  it('a ticket without Zeed has no Zeed result', () => {
    expect(checkTicket({ lines: [[1, 2, 3, 5, 6, 7]], zeed: null }, DRAW_2473, RULES).zeed).toBeNull();
  });

  it('rejects a ticket with no lines', () => {
    expect(() => checkTicket({ lines: [], zeed: null }, DRAW_2473, RULES)).toThrow(/at least one line/);
  });
});

describe('verdictFor: when the app may say "didn\'t win"', () => {
  it.each([
    [false, 'confirmed', false, 'needs_confirm'],
    [false, 'pending', null, 'needs_confirm'],
    [true, 'pending', null, 'waiting'],
    [true, 'single_source', true, 'won_unconfirmed'],
    [true, 'single_source', false, 'unconfirmed'],
    [true, 'confirmed', true, 'won'],
    [true, 'confirmed', false, 'not_won'],
  ] as const)('verified=%s draw=%s won=%s → %s', (ticketVerified, drawStatus, won, expected) => {
    expect(verdictFor({ ticketVerified, drawStatus, won })).toBe(expected);
  });

  it('"not_won" needs both a confirmed draw and verified numbers', () => {
    expect(verdictFor({ ticketVerified: true, drawStatus: 'single_source', won: false })).not.toBe('not_won');
    expect(verdictFor({ ticketVerified: false, drawStatus: 'confirmed', won: false })).not.toBe('not_won');
  });

  it('refuses to decide a published draw without a result', () => {
    expect(() => verdictFor({ ticketVerified: true, drawStatus: 'confirmed', won: null })).toThrow();
  });
});
