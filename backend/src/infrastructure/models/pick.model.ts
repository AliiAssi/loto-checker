import type { DrawOutlook } from '../../enums/draw-outlook';

/** Numbers for the next draw, made outside the API by the scripts in predictor/. */
export interface NextDrawPick {
  drawNumber: number;
  /** 6 numbers, ascending. */
  main: number[];
  /** What one ticket costs. */
  priceLbp: number;
  /** Missing while the jackpot is not announced. */
  outlook?: PickOutlook | undefined;
}

export interface PickOutlook {
  level: DrawOutlook;
  /** Of every 100 LBP played, on average and after tax. */
  paysBack: number;
  jackpotLbp: number;
  /** The jackpot it takes to make this a good draw. */
  goodFromLbp: number;
}

/** A pick as stored in D1, and who got it. */
export interface StoredPick extends NextDrawPick {
  /** null until a phone gets it. */
  sentAt: string | null;
  /** One user ID per phone that got it. */
  sentTo: string[];
}

export interface PickRow {
  draw_number: number;
  main_json: string;
  price_lbp: number;
  outlook_json: string | null;
  created_at: string;
  sent_at: string | null;
  sent_to_json: string;
}
