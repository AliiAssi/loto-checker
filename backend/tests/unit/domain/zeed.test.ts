import { describe, expect, it } from 'vitest';
import { checkZeed, isValidZeed, trailingDigitsMatched, zeedTiersPaid } from '../../../src/domain/zeed';
import { DRAW_2473, DRAW_2474, withoutSmallZeed } from '../../helpers/draws';

const PRIZES = DRAW_2473.zeedPrizes;

describe('Zeed suffix matching', () => {
  it.each([
    ['36679', '36679', 5],
    ['36679', '16679', 4],
    ['36679', '00679', 3],
    ['36679', '99979', 2],
    ['36679', '49229', 1],
    ['36679', '49225', 0],
    ['00012', '99912', 2], // a match must be unbroken from the last digit
    ['01234', '01234', 5], // leading zeros count
    ['12345', '02345', 4],
  ])('%s vs drawn %s → %i trailing digits', (ticket, drawn, expected) => {
    expect(trailingDigitsMatched(ticket, drawn)).toBe(expected);
  });
});

describe('Zeed tiers paid', () => {
  it.each([
    [5, false, [5]],
    [4, false, [4]],
    [3, false, [3]],
    [2, false, [2]],
    [1, false, []],
    [0, false, []],
    [5, true, [5, 4, 3, 2]],
    [3, true, [3, 2]],
    [1, true, []],
  ])('%i digits, cumulative=%s → %j', (digits, cumulative, expected) => {
    expect(zeedTiersPaid(digits, cumulative)).toEqual(expected);
  });
});

describe('checkZeed', () => {
  it('pays only the highest tier by default', () => {
    const r = checkZeed('11342', '67342', PRIZES, false);
    expect(r.matchedDigits).toBe(3);
    expect(r.tiersPaid).toEqual([3]);
    expect(r.amountLbp).toBe(800_000);
    expect(r.amountKnown).toBe(true);
  });

  it.each([
    ['2473, half level', DRAW_2473, ['17342', '11342', '11142'], [10_000_000, 800_000, 80_000]],
    ['2474, full level', DRAW_2474, ['19225', '11225', '11125'], [20_000_000, 1_600_000, 160_000]],
  ])('pays what the draw itself lists for the last 4, 3 and 2 digits (%s)', (_, draw, tickets, expected) => {
    expect(tickets.map((t) => checkZeed(t, draw.numbers.zeed, draw.zeedPrizes, false).amountLbp)).toEqual(expected);
  });

  it('adds up the tiers when the cumulative option is on', () => {
    const r = checkZeed('17342', '67342', PRIZES, true);
    expect(r.tiersPaid).toEqual([4, 3, 2]);
    expect(r.amountLbp).toBe(10_000_000 + 800_000 + 80_000);
  });

  it('the 5-digit prize comes from the draw page', () => {
    expect(checkZeed('67342', '67342', PRIZES, false).amountLbp).toBe(542_828_423);
  });

  it('marks the amount unknown when the draw page had no amount for a won tier', () => {
    const r = checkZeed('67342', '67342', { ...PRIZES, 5: null }, false);
    expect(r.tiersPaid).toEqual([5]);
    expect(r.amountKnown).toBe(false);
  });

  it.each([
    ['17342', 4],
    ['11342', 3],
    ['11142', 2],
  ])('a win on %s (last %i digits) has an unknown amount when it was not read for the draw', (ticket, tier) => {
    const r = checkZeed(ticket, '67342', withoutSmallZeed(DRAW_2473).zeedPrizes, false);
    expect(r).toMatchObject({ tiersPaid: [tier], amountLbp: 0, amountKnown: false });
  });

  it('no match pays nothing', () => {
    const r = checkZeed('36679', '49225', PRIZES, false);
    expect(r).toMatchObject({ matchedDigits: 0, tiersPaid: [], amountLbp: 0, amountKnown: true });
  });

  it.each(['3667', '366790', '36a79', ' 36679', ''])('rejects the invalid Zeed %j', (bad) => {
    expect(isValidZeed(bad)).toBe(false);
    expect(() => checkZeed(bad, '67342', PRIZES, false)).toThrow(/5 digits/);
  });
});
