/**
 * Loto 6/42 prize tiers, best first.
 * T1 = 6 numbers, T2 = 5 + bonus, T3 = 5, T4 = 4, T5 = 3.
 */
export const PRIZE_TIERS = ['T1', 'T2', 'T3', 'T4', 'T5'] as const;
export type PrizeTier = (typeof PRIZE_TIERS)[number];
