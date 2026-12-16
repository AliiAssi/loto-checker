/** What happened when the pipeline looked at a draw. */
export const DRAW_CHECK_OUTCOMES = [
  'unpublished', // neither site has it yet
  'waiting_second_source', // one site has it; waiting for the other (up to ~12h)
  'single_source', // stored from one site after ~12h: shown as "not confirmed yet"
  'confirmed', // both sites agree: stored as confirmed
  'already_confirmed', // nothing to do
  'conflict', // the sites disagree: never stored or notified, retried later
  'source_error', // pages couldn't be fetched or made no sense
] as const;
export type DrawCheckOutcome = (typeof DRAW_CHECK_OUTCOMES)[number];

/** Outcomes the admin should look at. */
export const PROBLEM_OUTCOMES: readonly DrawCheckOutcome[] = ['conflict', 'source_error', 'single_source'];
