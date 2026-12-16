/**
 * What the result screen tells the customer. "not_won" is only ever produced when the
 * draw is confirmed by two sources AND the ticket's numbers were verified.
 */
export const VERDICTS = [
  'needs_confirm', // the ticket reading needs the customer to check the numbers first
  'waiting', // the draw hasn't been published yet
  'won',
  'won_unconfirmed', // looks like a win, but only one results source so far
  'unconfirmed', // no win found, but only one results source so far: never say "didn't win"
  'not_won',
] as const;
export type Verdict = (typeof VERDICTS)[number];
