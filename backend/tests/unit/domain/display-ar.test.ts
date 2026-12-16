import { describe, expect, it } from 'vitest';
import {
  SAFETY_FOOTER_AR,
  TIER_LABEL_AR,
  bannerAr,
  formatDayMonth,
  formatDrawWhenAr,
  formatLbp,
  formatNumber,
  formatUsdApprox,
  pushMessageAr,
  zeedLineAr,
} from '../../../src/domain/display-ar';
import { VERDICTS } from '../../../src/enums/verdict';

const EASTERN_ARABIC_DIGITS = /[٠-٩۰-۹]/;

describe('number formatting (Western digits, like the ticket)', () => {
  it.each([
    [0, '0'],
    [400_000, '400,000'],
    [2_244_605, '2,244,605'],
    [7_485_516_500, '7,485,516,500'],
    [999, '999'],
    [1000, '1,000'],
  ])('%i → %s', (n, expected) => {
    expect(formatNumber(n)).toBe(expected);
  });

  it('formats LBP and approximate USD', () => {
    expect(formatLbp(2_244_605)).toBe('2,244,605 ل.ل.');
    expect(formatUsdApprox(2_244_605, 89_500)).toBe('≈ $25');
    expect(formatUsdApprox(6_540_688_000, 89_500)).toBe('≈ $73,080');
    expect(formatUsdApprox(40_000, 89_500)).toBe('≈ أقل من $1');
  });
});

describe('Arabic labels', () => {
  it('uses the tier names from the brief', () => {
    expect(TIER_LABEL_AR.T2).toBe('5 أرقام + الرقم الإضافي');
    expect(TIER_LABEL_AR.T5).toBe('3 أرقام');
  });

  it('describes Zeed matches', () => {
    expect(zeedLineAr(3)).toBe('زيد: آخر 3 أرقام ✓');
    expect(zeedLineAr(2)).toBe('زيد: آخر رقمين ✓');
    expect(zeedLineAr(null)).toBe('زيد: ما في ربح');
  });

  it('describes when the draw happens', () => {
    expect(formatDayMonth('2026-12-14')).toBe('14/12');
    expect(formatDrawWhenAr('2026-12-14')).toBe('يوم الاثنين 14/12 الساعة 7:30 المسا');
    expect(formatDrawWhenAr('2026-04-07')).toBe('يوم الثلاثاء 7/4 الساعة 7:30 المسا');
  });
});

describe('result banner', () => {
  it('matches the brief for the main cases', () => {
    expect(bannerAr('won')).toBe('مبروك! ربحت');
    expect(bannerAr('not_won')).toBe('ما ربحت هالمرة');
    expect(bannerAr('waiting', '2026-12-14')).toBe(
      'السحب يوم الاثنين 14/12 الساعة 7:30 المسا — منبعتلك خبر لما تطلع النتيجة',
    );
  });

  it('has a distinct message for every verdict, and only "not_won" says he didn\'t win', () => {
    const texts = VERDICTS.map((v) => bannerAr(v, '2026-12-14'));
    expect(new Set(texts).size).toBe(VERDICTS.length);
    expect(texts.filter((t) => t.includes('ما ربحت'))).toEqual(['ما ربحت هالمرة']);
  });

  it('never uses Eastern Arabic digits', () => {
    const all = [
      ...VERDICTS.map((v) => bannerAr(v, '2026-12-14')),
      ...VERDICTS.map((v) => pushMessageAr(v, 2475) ?? ''),
      formatLbp(2_244_605),
      SAFETY_FOOTER_AR,
    ];
    for (const text of all) expect(text).not.toMatch(EASTERN_ARABIC_DIGITS);
  });
});

describe('push messages', () => {
  it('uses the brief\'s wording', () => {
    expect(pushMessageAr('won', 2475)).toBe('🎉 مبروك! ورقتك ربحت بسحب 2475');
    expect(pushMessageAr('not_won', 2475)).toBe('نتيجة سحب 2475 طلعت — ما في ربح هالمرة');
  });

  it('sends nothing while the result is pending, unconfirmed with no win, or needs checking', () => {
    expect(pushMessageAr('waiting', 2475)).toBeNull();
    expect(pushMessageAr('unconfirmed', 2475)).toBeNull();
    expect(pushMessageAr('needs_confirm', 2475)).toBeNull();
  });
});
