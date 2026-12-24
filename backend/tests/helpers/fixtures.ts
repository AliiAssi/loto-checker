import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HttpError, type HttpResponseText, type IHttpClient } from '../../src/infrastructure/clients/http-client';
import { RESULTS_URLS } from '../../src/infrastructure/clients/results/results-sources';

export const HTML_FIXTURES_DIR = fileURLToPath(new URL('../fixtures/html/', import.meta.url));

export function htmlFixture(name: string): string {
  return readFileSync(HTML_FIXTURES_DIR + name, 'utf8');
}

export function allHtmlFixtureNames(): string[] {
  return readdirSync(HTML_FIXTURES_DIR).filter((f) => f.endsWith('.html')).sort();
}

type Route = string | (() => string) | Error;

/** Serves canned pages by URL and records every request. Unknown URLs answer 404. */
export class FakeHttpClient implements IHttpClient {
  readonly requests: string[] = [];
  private readonly routes = new Map<string, Route>();

  set(url: string, route: Route): this {
    this.routes.set(url, route);
    return this;
  }

  async getText(url: string): Promise<HttpResponseText> {
    this.requests.push(url);
    const route = this.routes.get(url);
    if (route === undefined) throw new HttpError(url, 404, 'HTTP 404');
    if (route instanceof Error) throw route;
    return { status: 200, body: typeof route === 'function' ? route() : route };
  }
}

/** The pages each site serves today: 2474 published, 2475 not yet (with the sidebar trap). */
export function realSitesToday(): FakeHttpClient {
  return new FakeHttpClient()
    .set(RESULTS_URLS.lebanonLottoDraw(2473), htmlFixture('lebanon-lotto_draw_2473_published.html'))
    .set(RESULTS_URLS.lebanonLottoDraw(2474), htmlFixture('lebanon-lotto_draw_2474_published.html'))
    .set(RESULTS_URLS.lebanonLottoDraw(2475), htmlFixture('lebanon-lotto_draw_2475_UNPUBLISHED_trap_live2.html'))
    .set(RESULTS_URLS.lebanonLottoZeedIndex(), htmlFixture('lebanon-lotto_zeed_index_latest_2474.html'))
    .set(RESULTS_URLS.lebanonLottoDrawsIndex(2026), htmlFixture('lebanon-lotto_past_results_2026.html'))
    .set(RESULTS_URLS.lebanonLotoZeed(2473), htmlFixture('lebanon-loto_zeed_2473.html'))
    .set(RESULTS_URLS.lebanonLotoZeed(2474), htmlFixture('lebanon-loto_zeed_2474.html'))
    .set(RESULTS_URLS.lebanonLotoZeed(2475), htmlFixture('lebanon-loto_zeed_2474.html')) // not out yet: the latest draw's page
    .set(RESULTS_URLS.lotoLibanaisLoto(2474), htmlFixture('loto-libanais_loto_2474.html'))
    .set(RESULTS_URLS.lotoLibanaisZeed(2474), htmlFixture('loto-libanais_zeed_2474.html'))
    .set(RESULTS_URLS.lotoLibanaisLoto(2475), htmlFixture('loto-libanais_loto_2475_UNPUBLISHED.html'))
    .set(RESULTS_URLS.lotoLibanaisZeed(2475), htmlFixture('loto-libanais_zeed_2475_UNPUBLISHED.html'))
    .set(RESULTS_URLS.lotteryGuruLatest(), htmlFixture('lotteryguru_latest_2026-12-10.html'))
    .set(RESULTS_URLS.lotteryGuruHistory(), htmlFixture('lotteryguru_history_page1.html'));
}
