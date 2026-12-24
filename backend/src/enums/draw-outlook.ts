/** How much a ticket pays back in a draw, next to other draws. It depends on the jackpot. */
export const DRAW_OUTLOOKS = ['weak', 'usual', 'good'] as const;
export type DrawOutlook = (typeof DRAW_OUTLOOKS)[number];
