import type { DrawEntry } from '../../domain/schedule';
import type { DrawCheckOutcome } from '../../enums/draw-check-outcome';
import type { DrawCheck, StoredDraw, StoredDrawStatus } from '../models/draw.model';

export interface IDrawRepository {
  get(drawNumber: number): Promise<StoredDraw | null>;
  latest(): Promise<StoredDraw | null>;
  /** Newest first by default. */
  listByStatus(status: StoredDrawStatus, limit: number, order?: 'newest' | 'oldest'): Promise<StoredDraw[]>;
  /** Stored draw numbers in [from, to]. */
  numbersBetween(from: number, to: number): Promise<number[]>;
  save(draw: StoredDraw): Promise<void>;
  delete(drawNumber: number): Promise<void>;
}

export interface IDrawCalendarRepository {
  all(): Promise<DrawEntry[]>;
  upsertMany(entries: DrawEntry[], updatedAt: string): Promise<void>;
}

export interface IDrawCheckRepository {
  add(check: DrawCheck): Promise<void>;
  recent(limit: number, outcomes?: readonly DrawCheckOutcome[]): Promise<DrawCheck[]>;
  /** Deletes checks older than the given time; returns how many. */
  prune(olderThan: string): Promise<number>;
}
