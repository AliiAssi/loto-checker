import type { IngestOutcome } from './draw-ingest.service.interface';

export interface PollReport {
  checkedAt: string;
  /** Draws that were due for a check. */
  targets: number[];
  outcomes: IngestOutcome[];
}

export interface MaintenanceReport {
  checkedAt: string;
  calendarEntries: number;
  backfilled: IngestOutcome[];
  prunedChecks: number;
}

/**
 * What the cron jobs and the admin endpoints run. Each run does a small, bounded amount of work, and
 * ends by checking tickets that earlier runs left behind.
 */
export interface IResultsPollingService {
  /** Check the draws that are due: the next draw once its time has passed, plus unconfirmed ones. */
  poll(now: Date): Promise<PollReport>;
  /** Nightly: refresh the draws index, fill a few missing draws, prune old check logs. */
  maintain(now: Date): Promise<MaintenanceReport>;
  /** Fetch a range of past draws (admin). */
  backfill(from: number, to: number, now: Date): Promise<IngestOutcome[]>;
  /** Re-read the draws index for this year (and last year in January). Returns entries read. */
  refreshCalendar(now: Date): Promise<number>;
}
