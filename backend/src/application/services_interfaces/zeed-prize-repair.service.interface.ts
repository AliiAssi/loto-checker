import type { ZeedPrizes } from '../../domain/types';

export interface ZeedPrizeRepairOptions {
  from: number;
  to: number;
  /** false: read the pages and report what would change, but write nothing. */
  apply: boolean;
}

/** A stored win whose amount changes. null: the amount isn't known. */
export interface RepairedResult {
  ticketId: string;
  beforeLbp: number | null;
  afterLbp: number | null;
}

export interface RepairedDraw {
  drawNumber: number;
  /**
   * The 4/3/2-digit prizes: `known` were stored already; `read` come from the draw's page now;
   * `unknown` couldn't be read (see `reason`); `not_stored` means we don't have this draw.
   */
  amounts: 'known' | 'read' | 'unknown' | 'not_stored';
  reason?: string;
  zeedPrizes: ZeedPrizes | null;
  results: RepairedResult[];
}

export interface ZeedPrizeRepairReport {
  applied: boolean;
  draws: RepairedDraw[];
}

/** Reads the Zeed prizes missing from stored draws, and corrects the ticket results that used other amounts. */
export interface IZeedPrizeRepairService {
  repair(options: ZeedPrizeRepairOptions): Promise<ZeedPrizeRepairReport>;
}
