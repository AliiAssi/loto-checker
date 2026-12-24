import type { DrawEntry } from '../../domain/schedule';
import type { DrawResult, LotoPrizes, SmallZeedPrizes } from '../../domain/types';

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

/** The Zeed prizes page on lebanon-lotto.com. It only shows the latest draw. */
export interface ZeedDividends {
  drawNumber: number;
  drawDate: string;
  top: { amountLbp: number | null; winners: number };
  small: SmallZeedPrizes;
}

export interface IZeedDividendsSource {
  fetchLatest(): Promise<ZeedDividends | null>;
}

export type SmallZeedPrizesResult =
  | { status: 'published'; prizes: SmallZeedPrizes }
  /** The site doesn't list this draw's amounts (yet). */
  | { status: 'unpublished'; reason: string }
  /** The page isn't for the draw we know, or its layout changed, or the fetch failed. */
  | { status: 'invalid'; reason: string };

/** A site that lists the 4/3/2-digit Zeed prizes of any draw, past ones included. */
export interface ISmallZeedPrizesSource {
  /** `draw` is the draw as we know it: the page must show the same one. */
  fetchPrizes(draw: DrawResult): Promise<SmallZeedPrizesResult>;
}

/** The draws index: draw number ↔ date for a whole year (no numbers). */
export interface IDrawsIndexSource {
  fetchYear(year: number): Promise<DrawEntry[]>;
}

/** Third source, numbers only, looked up by date. Used only to explain a disagreement. */
export interface ITieBreakerSource {
  fetchByDate(date: string): Promise<{ date: string; main: number[]; bonus: number } | null>;
}
