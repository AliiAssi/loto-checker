import type { DrawResult } from '../../domain/types';
import type { DrawCheckOutcome } from '../../enums/draw-check-outcome';
import type { SourceName } from '../clients_interfaces/results-source.interface';

export type StoredDrawStatus = 'confirmed' | 'single_source';

/** What one site said about a draw, kept with the stored draw. */
export interface SourceSummary {
  source: SourceName;
  status: 'published' | 'unpublished' | 'invalid';
  reason?: string;
}

/** A published draw as stored in D1. */
export interface StoredDraw {
  result: DrawResult;
  status: StoredDrawStatus;
  zeedWinners: number | null;
  sources: SourceSummary[];
  firstSeenAt: string;
  fetchedAt: string;
  confirmedAt: string | null;
}

export interface DrawCheck {
  id?: number;
  drawNumber: number;
  checkedAt: string;
  outcome: DrawCheckOutcome;
  detail?: Record<string, unknown>;
}

/** Row shapes, exactly as D1 returns them. */
export interface DrawRow {
  draw_number: number;
  draw_date: string;
  main_json: string;
  bonus: number;
  zeed: string;
  loto_prizes_json: string;
  zeed_prizes_json: string;
  zeed_winners: number | null;
  status: StoredDrawStatus;
  sources_json: string;
  first_seen_at: string;
  fetched_at: string;
  confirmed_at: string | null;
}

export interface DrawCheckRow {
  id: number;
  draw_number: number;
  checked_at: string;
  outcome: DrawCheckOutcome;
  detail_json: string | null;
}
