/** Events in the admin's activity feed. */
export const ACTIVITY_TYPES = [
  'signup',
  'login',
  'account_linked', // a Google sign-in joined an existing email + password account
  'scan', // a ticket was read (payload: the numbers read, agreed or not)
  'scan_retake', // the photo wasn't usable
  'scan_unavailable', // no AI model answered
  'scan_limit', // a customer hit their daily limit
  'global_cap', // everyone's daily limit was reached
  'confirm', // the customer confirmed/corrected the numbers
  'result', // a ticket got its result for a draw
  'notified', // a push notification was sent
  'notify_failed',
  'pick_sent', // the predictor's numbers for the next draw were pushed to the admins
  'draw_withdrawn', // a single-source draw was taken back after a conflict
  'blocked',
  'unblocked',
  'approved',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
