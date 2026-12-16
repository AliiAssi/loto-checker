import type { DrawEntry } from '../../domain/schedule';
import type { LotoPrizes } from '../../domain/types';

export const SOURCE_NAMES = ['lebanon-lotto', 'loto-libanais', 'lotteryguru'] as const;
export type SourceName = (typeof SOURCE_NAMES)[number];

/** One results site's view of a draw. */
export interface SourceDraw {
  source: SourceName;
  drawNumber: number;
  /** The draw date the page shows, if it shows one. */
  drawDate: string | null;
  /** Sorted ascending. */
  main: number[];
  bonus: number;
  /** null when this site's Zeed part isn't available yet. */
  zeed: string | null;
  /** null when the site has no usable prize table. */
  lotoPrizes: LotoPrizes | null;
  /** The shared 5-digit Zeed prize: amount per winner (null with no winner) and winner count. */
  zeedTop: { amountLbp: number | null; winners: number } | null;
}

export type SourceResult =
  | { status: 'published'; draw: SourceDraw }
  /** The page exists but the draw isn't out yet (both sites answer 200 for future draws). */
  | { status: 'unpublished'; reason: string }
  /** The page looked published but its data didn't make sense, or the fetch failed. */
  | { status: 'invalid'; reason: string };

/** A results site that can be asked for one draw by number. */
export interface IResultsSource {
  readonly name: SourceName;
  fetchDraw(drawNumber: number): Promise<SourceResult>;
}

/** The latest Zeed prizes page on lebanon-lotto.com: the only place listing the 4/3/2-digit prizes. */
export interface ZeedDividends {
  drawNumber: number;
  drawDate: string;
  top: { amountLbp: number | null; winners: number };
  fixed: { 4: number; 3: number; 2: number };
}

export interface IZeedDividendsSource {
  fetchLatest(): Promise<ZeedDividends | null>;
}

/** The draws index: draw number ↔ date for a whole year (no numbers). */
export interface IDrawsIndexSource {
  fetchYear(year: number): Promise<DrawEntry[]>;
}

/** Third source, numbers only, looked up by date. Used only to explain a disagreement. */
export interface ITieBreakerSource {
  fetchByDate(date: string): Promise<{ date: string; main: number[]; bonus: number } | null>;
}
