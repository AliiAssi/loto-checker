import type { DrawCalendar } from '../../domain/schedule';
import type { DrawCheckOutcome } from '../../enums/draw-check-outcome';
import type { DrawStatus } from '../../enums/draw-status';

export interface IngestOptions {
  now: Date;
  calendar: DrawCalendar;
}

export interface IngestOutcome {
  drawNumber: number;
  outcome: DrawCheckOutcome;
  /** The draw's status after this check. */
  status: DrawStatus;
  detail?: Record<string, unknown>;
}

/** Fetches one draw from both results sites, cross-checks them, and stores it when allowed. */
export interface IDrawIngestService {
  ingest(drawNumber: number, options: IngestOptions): Promise<IngestOutcome>;
}
