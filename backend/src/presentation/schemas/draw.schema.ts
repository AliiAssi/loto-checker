import type { AppConfig } from '../../core/config';
import { TIER_LABEL_AR, ZEED_TIER_LABEL_AR, formatLbp } from '../../domain/display-ar';
import { PRIZE_TIERS, type PrizeTier } from '../../enums/prize-tier';
import { ZEED_TIERS, type ZeedTier } from '../../enums/zeed-tier';
import type { StoredDraw } from '../../infrastructure/models/draw.model';

export interface DrawPrizeRow {
  tier: PrizeTier;
  label: string;
  winners: number | null;
  amountLbp: number | null;
  /** Formatted, e.g. "2,244,605 ل.ل."; null when nobody won this tier. */
  amount: string | null;
}

export interface ZeedPrizeRow {
  tier: ZeedTier;
  label: string;
  amountLbp: number | null;
  amount: string | null;
}

/** GET /v1/draws/:n and /v1/draws/latest. */
export interface DrawResponse {
  drawNumber: number;
  drawDate: string;
  status: StoredDraw['status'];
  /** Arabic, for the apps: shown next to the numbers. */
  statusLabel: string;
  main: number[];
  bonus: number;
  zeed: string;
  lotoPrizes: DrawPrizeRow[];
  zeedPrizes: ZeedPrizeRow[];
  zeedWinners: number | null;
}

export const STATUS_LABEL_AR: Record<StoredDraw['status'], string> = {
  confirmed: 'النتيجة مؤكدة',
  single_source: 'نتيجة غير مؤكدة بعد',
};

export function toDrawResponse(draw: StoredDraw, config: AppConfig): DrawResponse {
  const r = draw.result;
  const zeedAmount = (tier: ZeedTier): number | null =>
    r.zeedPrizes[tier] ?? (tier === 5 ? null : config.zeedFixedPrizesLbp[tier]);
  return {
    drawNumber: r.drawNumber,
    drawDate: r.drawDate,
    status: draw.status,
    statusLabel: STATUS_LABEL_AR[draw.status],
    main: [...r.numbers.main],
    bonus: r.numbers.bonus,
    zeed: r.numbers.zeed,
    lotoPrizes: PRIZE_TIERS.map((tier) => {
      const { amountLbp, winners } = r.lotoPrizes[tier];
      return { tier, label: TIER_LABEL_AR[tier], winners, amountLbp, amount: amountLbp ? formatLbp(amountLbp) : null };
    }),
    zeedPrizes: ZEED_TIERS.map((tier) => {
      const amountLbp = zeedAmount(tier);
      return { tier, label: ZEED_TIER_LABEL_AR[tier], amountLbp, amount: amountLbp ? formatLbp(amountLbp) : null };
    }),
    zeedWinners: draw.zeedWinners,
  };
}
