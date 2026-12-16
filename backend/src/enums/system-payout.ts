/**
 * How a 7–10 number "system" line pays.
 * all_combinations: every 6-number combination inside the line is its own line (the standard rule).
 * best_combination_only: only the single best combination pays (fallback if LLDJ says otherwise).
 */
export const SYSTEM_PAYOUTS = ['all_combinations', 'best_combination_only'] as const;
export type SystemPayout = (typeof SYSTEM_PAYOUTS)[number];
