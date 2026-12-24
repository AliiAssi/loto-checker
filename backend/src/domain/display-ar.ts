import type { DrawOutlook } from '../enums/draw-outlook';
import type { PrizeTier } from '../enums/prize-tier';
import type { TicketStatus } from '../enums/ticket-status';
import type { Verdict } from '../enums/verdict';
import type { ZeedTier } from '../enums/zeed-tier';
import { DRAW_LOCAL_TIME } from './constants';
import { weekdayOf } from './schedule';

// All customer-facing Arabic text lives here, so wording fixes need only a backend deploy.
// Numbers always use Western digits (0–9), to match what's printed on the ticket.

export const TIER_LABEL_AR: Record<PrizeTier, string> = {
  T1: '6 أرقام',
  T2: '5 أرقام + الرقم الإضافي',
  T3: '5 أرقام',
  T4: '4 أرقام',
  T5: '3 أرقام',
};

export const ZEED_TIER_LABEL_AR: Record<ZeedTier, string> = {
  5: 'كل الأرقام الخمسة',
  4: 'آخر 4 أرقام',
  3: 'آخر 3 أرقام',
  2: 'آخر رقمين',
};

export const WEEKDAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] as const;

export const SAFETY_FOOTER_AR = 'تأكّد دايماً من نقطة بيع اللوتو قبل ما ترمي الورقة';
export const AMOUNT_UNKNOWN_AR = 'المبلغ بيتأكّد بنقطة البيع';
export const ZEED_NO_WIN_AR = 'زيد: ما في ربح';

/** 2244605 → "2,244,605" */
export function formatNumber(n: number): string {
  const rounded = Math.round(n);
  const sign = rounded < 0 ? '-' : '';
  return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatLbp(amountLbp: number): string {
  return `${formatNumber(amountLbp)} ل.ل.`;
}

/** Approximate USD, always labelled as approximate. */
export function formatUsdApprox(amountLbp: number, lbpPerUsd: number): string {
  const usd = amountLbp / lbpPerUsd;
  if (usd < 1) return '≈ أقل من $1';
  return `≈ $${formatNumber(usd)}`;
}

/** "2026-12-14" → "14/12" */
export function formatDayMonth(date: string): string {
  const [, month, day] = date.split('-');
  return `${Number(day)}/${Number(month)}`;
}

function drawTimeAr(): string {
  const hour12 = DRAW_LOCAL_TIME.hour % 12 || 12;
  const minutes = String(DRAW_LOCAL_TIME.minute).padStart(2, '0');
  const period = DRAW_LOCAL_TIME.hour >= 12 ? 'المسا' : 'الصبح';
  return `${hour12}:${minutes} ${period}`;
}

/** "2026-12-14" → "يوم الاثنين 14/12 الساعة 7:30 المسا" */
export function formatDrawWhenAr(drawDate: string): string {
  return `يوم ${WEEKDAY_AR[weekdayOf(drawDate)]} ${formatDayMonth(drawDate)} الساعة ${drawTimeAr()}`;
}

export function zeedLineAr(tier: ZeedTier | null): string {
  return tier === null ? ZEED_NO_WIN_AR : `زيد: ${ZEED_TIER_LABEL_AR[tier]} ✓`;
}

/** The big result banner. drawDate is used for the "draw is on …" message while waiting. */
export function bannerAr(verdict: Verdict, drawDate?: string | null): string {
  switch (verdict) {
    case 'won':
      return 'مبروك! ربحت';
    case 'not_won':
      return 'ما ربحت هالمرة';
    case 'won_unconfirmed':
      return 'مبروك! شكلك ربحت — النتيجة غير مؤكدة بعد';
    case 'unconfirmed':
      return 'نتيجة غير مؤكدة بعد — منتأكد ومنخبرك';
    case 'waiting':
      return drawDate
        ? `السحب ${formatDrawWhenAr(drawDate)} — منبعتلك خبر لما تطلع النتيجة`
        : 'النتيجة ما طلعت بعد — منبعتلك خبر لما تطلع';
    case 'needs_confirm':
      return 'تأكّد من الأرقام قبل ما نفحص الورقة';
  }
}

export const TICKET_STATUS_LABEL_AR: Record<TicketStatus, string> = {
  needs_confirm: 'لازم تتأكّد من الأرقام',
  waiting_draw: 'ناطر السحب',
  checked: 'تم الفحص',
  error: 'في مشكلة بالورقة',
};

export const PUSH_TITLE_AR = 'فحص اللوتو';

/** The big title of a result screen, with the short lines under it. The apps draw their own icon. */
export function headlineAr(verdict: Verdict, drawDate?: string | null): { title: string; details: string[] } {
  switch (verdict) {
    case 'won':
      return { title: 'مبروك! ربحت', details: [] };
    case 'not_won':
      return { title: 'ما ربحت هالمرة', details: [] };
    case 'won_unconfirmed':
      return { title: 'شكلك ربحت', details: ['بس النتيجة غير مؤكدة بعد'] };
    case 'unconfirmed':
      return { title: 'نتيجة غير مؤكدة بعد', details: ['منتأكد ومنخبرك'] };
    case 'waiting':
      return {
        title: 'الورقة محفوظة',
        details: drawDate ? [`السحب يوم ${drawDayAr(drawDate)}`, `الساعة ${drawTimeAr()}`] : ['النتيجة ما طلعت بعد'],
      };
    case 'needs_confirm':
      return { title: 'تأكّد من الأرقام', details: [] };
  }
}

/** "2026-12-10" → "الخميس 10/12" */
export function drawDayAr(drawDate: string): string {
  return `${WEEKDAY_AR[weekdayOf(drawDate)]} ${formatDayMonth(drawDate)}`;
}

/** "سحب 2474", "سحب 2473 و 2474" or "سحب 2473 لـ 2476" */
export function drawTitleAr(from: number | null, to: number | null): string {
  if (from === null) return 'سحب ؟';
  if (to === null || to <= from) return `سحب ${from}`;
  return to === from + 1 ? `سحب ${from} و ${to}` : `سحب ${from} لـ ${to}`;
}

/** For a ticket that covers several draws: how many of them won. */
export function wonDrawsAr(won: number, total: number): string {
  const count = won === 1 ? 'بسحب واحد' : won === 2 ? 'بسحبين' : `بـ ${won} سحوبات`;
  return `${count} من ${total}`;
}

export const MORE_DRAWS_AR = 'ولسا ناطرين باقي السحوبات';

/** Short badge for the ticket history list. */
export const VERDICT_BADGE_AR: Record<Verdict, string> = {
  won: 'ربحت',
  not_won: 'ما ربحت',
  won_unconfirmed: 'شكلك ربحت — غير مؤكد',
  unconfirmed: 'النتيجة غير مؤكدة بعد',
  waiting: 'ناطر السحب',
  needs_confirm: 'تأكّد من الأرقام',
};

/** When a single-source result is taken back after a second site disagreed. */
export function withdrawnPushAr(drawNumber: number): string {
  return `⚠️ نتيجة سحب ${drawNumber} عم نتأكّد منها من جديد — منبعتلك خبر لما تتأكّد`;
}

export const RETAKE_AR = {
  not_a_ticket: 'هيدي الصورة ما فيها ورقة لوتو. صوّر ورقة اللوتو لحالها.',
  illegible: 'ما قدرنا نقرا الأرقام منيح. جرّب تصوّر مرة تانية.',
} as const;

export const RETAKE_TIPS_AR = [
  'صوّر بمطرح فيه ضو منيح',
  'حطّ الورقة على شي مسطّح',
  'قرّب التلفون لتعبّي الورقة الصورة كلها',
  'خلّي التلفون ثابت وما تهزّه',
];

export const LIMIT_AR = {
  daily_limit: 'وصلت للحد اليومي للفحص. جرّب بكرا.',
  busy_today: 'في كتير فحوصات اليوم. جرّب بكرا الصبح.',
  reading_unavailable: 'ما قدرنا نقرا الورقة هلّق. جرّب كمان شوي.',
} as const;

/** "≈ 14/4/2027": roughly when the prize must be claimed by. Shown as unconfirmed. */
export function claimDeadlineAr(date: string): string {
  const [year] = date.split('-');
  return `آخر مهلة لقبض الجائزة تقريباً ${formatDayMonth(date)}/${year} (غير مؤكد)`;
}

const DRAW_OUTLOOK_AR: Record<DrawOutlook, string> = {
  weak: 'سحب ضعيف، الأحسن تنطر جايزة أكبر',
  usual: 'سحب عادي',
  good: 'سحب منيح، جايزته الكبيرة عالية',
};

/**
 * Goes with the predictor's numbers wherever they show. Few people play them, so fewer share the prize, but
 * they win as often as any others, and it must never sound otherwise.
 */
export const PICK_NOTE_AR = 'الحظ نفسه متل أي ورقة. بس قلال بيلعبوا هالأرقام، فإذا ربحت بتتقاسم الجايزة مع ناس أقل.';

/** The push with the predictor's numbers, and how much their draw pays back. */
export function pickPushAr(
  pick: { drawNumber: number; main: readonly number[]; outlook?: { level: DrawOutlook; paysBack: number } | undefined },
  matchedLastTime: number | null,
): { title: string; body: string } {
  const { outlook } = pick;
  const draw = outlook
    ? `${DRAW_OUTLOOK_AR[outlook.level]}: بالمعدّل بيرجع ${outlook.paysBack} ليرة من كل 100 بعد الضريبة.\n`
    : '';
  const last = matchedLastTime === null ? '' : `المرة الماضية: ${matchedLastTime} من 6 صح. `;
  return {
    title: `أرقام مقترحة لسحب ${pick.drawNumber}`,
    body: `${pick.main.join(' ')}\n${draw}${last}${PICK_NOTE_AR}`,
  };
}

/** Push notification text, or null when no notification should be sent. */
export function pushMessageAr(verdict: Verdict, drawNumber: number): string | null {
  switch (verdict) {
    case 'won':
      return `🎉 مبروك! ورقتك ربحت بسحب ${drawNumber}`;
    case 'won_unconfirmed':
      return `🎉 شكلك ربحت بسحب ${drawNumber} — النتيجة غير مؤكدة بعد`;
    case 'not_won':
      return `نتيجة سحب ${drawNumber} طلعت — ما في ربح هالمرة`;
    default:
      return null;
  }
}
