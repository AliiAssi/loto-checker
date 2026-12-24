import type { StoredDraw, StoredDrawStatus } from '../../infrastructure/models/draw.model';

/** What a run has used so far. Its draws share this object, so a limit per run covers all of them together. */
export interface RunUsage {
  /** Batches of tickets checked. Each costs CPU time and a push request; the free plan limits both per run. */
  ticketBatches: number;
}

/**
 * What happens to tickets when the results pipeline stores or takes back a draw.
 * Implemented by TicketResultsService: check the waiting tickets and notify their owners.
 */
export interface IDrawPublishedHandler {
  /**
   * A draw was stored for the first time or changed status (new single_source, → confirmed, new confirmed),
   * or an earlier run left some of its tickets unchecked. Safe to call again: it only does what's left.
   */
  onDrawPublished(draw: StoredDraw, previousStatus: StoredDrawStatus | null, now: Date, run?: RunUsage): Promise<void>;
  /** A single-source draw was taken back because a second site contradicted it. */
  onDrawWithdrawn(drawNumber: number, now: Date): Promise<void>;
}
