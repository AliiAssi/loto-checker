/** Zeed tiers: how many trailing digits of the 5-digit Zeed number match, best first. */
export const ZEED_TIERS = [5, 4, 3, 2] as const;
export type ZeedTier = (typeof ZEED_TIERS)[number];
