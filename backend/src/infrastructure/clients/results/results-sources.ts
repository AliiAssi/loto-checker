import type { DrawEntry } from '../../../domain/schedule';
import type { DrawResult } from '../../../domain/types';
import type {
  IDrawsIndexSource,
  IResultsSource,
  ISmallZeedPrizesSource,
  ITieBreakerSource,
  IZeedDividendsSource,
  SmallZeedPrizesResult,
  SourceResult,
  ZeedDividends,
} from '../../clients_interfaces/results-source.interface';
import type { IHttpClient } from '../http-client';
import { parseLebanonLotoZeedPage } from './lebanon-loto.parser';
import {
  parseLebanonLottoDrawPage,
  parseLebanonLottoDrawsIndex,
  parseLebanonLottoZeedIndex,
} from './lebanon-lotto.parser';
import { parseLotoLibanaisLotoPage, parseLotoLibanaisZeedPage } from './loto-libanais.parser';
import { parseLotteryGuruPage } from './lotteryguru.parser';

export const RESULTS_URLS = {
  lebanonLottoDraw: (n: number) => `https://www.lebanon-lotto.com/lebanese-loto-results/draw-number/${n}.php`,
  lebanonLottoZeedIndex: () => 'https://www.lebanon-lotto.com/zeed/index.php',
  lebanonLottoDrawsIndex: (year: number) =>
    `https://www.lebanon-lotto.com/past_results_list.php?pastyearsresults=${year}`,
  lotoLibanaisLoto: (n: number) => `https://www.loto-libanais.com/loto/results/${n}`,
  lotoLibanaisZeed: (n: number) => `https://www.loto-libanais.com/zeed/results/${n}`,
  lebanonLotoZeed: (n: number) => `https://www.lebanon-loto.com/lottery/zeed/draw/${n}`,
  lotteryGuruLatest: () => 'https://lotteryguru.com/lebanon-lottery-results/lb-loto',
  lotteryGuruHistory: () => 'https://lotteryguru.com/lebanon-lottery-results/lb-loto/lb-loto-results-history',
};

const failed = (err: unknown) => ({ status: 'invalid' as const, reason: `fetch failed: ${(err as Error).message}` });

/** Primary source: lebanon-lotto.com (1 subrequest per draw). */
export class LebanonLottoSource implements IResultsSource, IZeedDividendsSource, IDrawsIndexSource {
  readonly name = 'lebanon-lotto' as const;

  constructor(private readonly http: IHttpClient) {}

  async fetchDraw(drawNumber: number): Promise<SourceResult> {
    try {
      const { body } = await this.http.getText(RESULTS_URLS.lebanonLottoDraw(drawNumber));
      return parseLebanonLottoDrawPage(body, drawNumber);
    } catch (err) {
      return failed(err);
    }
  }

  async fetchLatest(): Promise<ZeedDividends | null> {
    const { body } = await this.http.getText(RESULTS_URLS.lebanonLottoZeedIndex());
    return parseLebanonLottoZeedIndex(body);
  }

  async fetchYear(year: number): Promise<DrawEntry[]> {
    const { body } = await this.http.getText(RESULTS_URLS.lebanonLottoDrawsIndex(year));
    return parseLebanonLottoDrawsIndex(body);
  }
}

/** Secondary source: loto-libanais.com, Loto and Zeed pages (2 subrequests per draw). */
export class LotoLibanaisSource implements IResultsSource {
  readonly name = 'loto-libanais' as const;

  constructor(private readonly http: IHttpClient) {}

  async fetchDraw(drawNumber: number): Promise<SourceResult> {
    try {
      const [loto, zeedPage] = await Promise.all([
        this.http.getText(RESULTS_URLS.lotoLibanaisLoto(drawNumber)),
        this.http.getText(RESULTS_URLS.lotoLibanaisZeed(drawNumber)),
      ]);
      const result = parseLotoLibanaisLotoPage(loto.body, drawNumber);
      if (result.status !== 'published') return result;
      const zeed = parseLotoLibanaisZeedPage(zeedPage.body, drawNumber);
      if (zeed.status === 'invalid') return { status: 'invalid', reason: `Zeed page: ${zeed.reason}` };
      if (zeed.status === 'published') {
        if (zeed.zeed.drawDate && result.draw.drawDate && zeed.zeed.drawDate !== result.draw.drawDate) {
          return { status: 'invalid', reason: 'Loto and Zeed pages show different dates' };
        }
        result.draw.zeed = zeed.zeed.zeed;
        result.draw.zeedTop = zeed.zeed.zeedTop;
      }
      return result; // zeed stays null while the Zeed page isn't out: that can't confirm a draw
    } catch (err) {
      return failed(err);
    }
  }
}

/** The 4/3/2-digit Zeed prizes of any draw: lebanon-loto.com, one "t" (1 subrequest per draw). */
export class LebanonLotoZeedSource implements ISmallZeedPrizesSource {
  constructor(private readonly http: IHttpClient) {}

  async fetchPrizes(draw: DrawResult): Promise<SmallZeedPrizesResult> {
    try {
      const { body } = await this.http.getText(RESULTS_URLS.lebanonLotoZeed(draw.drawNumber));
      return parseLebanonLotoZeedPage(body, draw);
    } catch (err) {
      return failed(err);
    }
  }
}

/** Tie-breaker: lotteryguru.com, by date (1–2 subrequests). Only used to explain a disagreement. */
export class LotteryGuruSource implements ITieBreakerSource {
  constructor(private readonly http: IHttpClient) {}

  async fetchByDate(date: string) {
    for (const url of [RESULTS_URLS.lotteryGuruLatest(), RESULTS_URLS.lotteryGuruHistory()]) {
      try {
        const { body } = await this.http.getText(url);
        const hit = parseLotteryGuruPage(body).find((r) => r.date === date);
        if (hit) return hit;
      } catch {
        // try the next page
      }
    }
    return null;
  }
}
