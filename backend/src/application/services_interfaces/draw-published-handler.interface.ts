import type { StoredDraw, StoredDrawStatus } from '../../infrastructure/models/draw.model';

/**
 * What happens to tickets when the results pipeline stores or takes back a draw.
 * Implemented by TicketResultsService: check the waiting tickets and notify their owners.
 */
export interface IDrawPublishedHandler {
  /** A draw was stored for the first time or changed status (new single_source, → confirmed, new confirmed). */
  onDrawPublished(draw: StoredDraw, previousStatus: StoredDrawStatus | null, now: Date): Promise<void>;
  /** A single-source draw was taken back because a second site contradicted it. */
  onDrawWithdrawn(drawNumber: number, now: Date): Promise<void>;
}
