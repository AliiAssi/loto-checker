import type { DrawCalendar } from '../../domain/schedule';
import type { DrawCheckOutcome } from '../../enums/draw-check-outcome';
import type { DrawStatus } from '../../enums/draw-status';
import type { RunUsage } from './draw-published-handler.interface';

export interface IngestOptions {
  now: Date;
  calendar: DrawCalendar;
  /** Shared by the draws of one run. */
  run?: RunUsage;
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
