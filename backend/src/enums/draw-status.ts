/**
 * pending: not published yet (or not fetched).
 * single_source: only one results site had it ~12h after the draw. Shown as "not confirmed yet".
 * confirmed: both results sites agree on the 6 numbers, the bonus and Zeed.
 */
export const DRAW_STATUSES = ['pending', 'single_source', 'confirmed'] as const;
export type DrawStatus = (typeof DRAW_STATUSES)[number];
