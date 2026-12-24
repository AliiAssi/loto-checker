import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AppContainer } from '../../src/core/registry';
import { DrawCalendar } from '../../src/domain/schedule';
import { RESULTS_URLS } from '../../src/infrastructure/clients/results/results-sources';
import { buildTestContainer, RecordingPublishedHandler } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { CALENDAR_2026, DRAW_2473, DRAW_2474 } from '../helpers/draws';
import { type FakeHttpClient, htmlFixture, realSitesToday } from '../helpers/fixtures';

let d1: TestD1;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());

let http: FakeHttpClient;
let published: RecordingPublishedHandler;
let container: AppContainer;
beforeEach(async () => {
  await d1.reset();
  http = realSitesToday();
  published = new RecordingPublishedHandler();
  container = buildTestContainer({ db: d1.db, http, published });
});

const calendar = new DrawCalendar(CALENDAR_2026);
const ingest = (drawNumber: number, nowIso: string) =>
  container.resolve('drawIngestService').ingest(drawNumber, { now: new Date(nowIso), calendar });
const draws = () => container.resolve('drawRepository');

/** Draw 2474's secondary pages, hidden: as if loto-libanais.com hadn't published yet. */
function secondaryNotYet() {
  http
    .set(RESULTS_URLS.lotoLibanaisLoto(2474), htmlFixture('loto-libanais_loto_2475_UNPUBLISHED.html'))
    .set(RESULTS_URLS.lotoLibanaisZeed(2474), htmlFixture('loto-libanais_zeed_2475_UNPUBLISHED.html'));
}

/** loto-libanais.com reporting a different bonus for 2474. */
function secondaryDisagrees() {
  const swapped = htmlFixture('loto-libanais_loto_2474.html').replace(
    '/images/lotto_balls/loto-libanais-lldj-lebanon-31.gif',
    '/images/lotto_balls/loto-libanais-lldj-lebanon-32.gif',
  );
  http.set(RESULTS_URLS.lotoLibanaisLoto(2474), swapped);
}

describe('both sites agree → confirmed', () => {
  it('stores draw 2474 as confirmed with prizes from the primary and Zeed prizes from the dividends page', async () => {
    const outcome = await ingest(2474, '2026-12-10T18:30:00Z');
    expect(outcome).toMatchObject({ drawNumber: 2474, outcome: 'confirmed', status: 'confirmed' });

    const stored = await draws().get(2474);
    expect(stored?.status).toBe('confirmed');
    expect(stored?.result).toEqual({
      ...DRAW_2474,
      zeedPrizes: { 5: 533_333_333, 4: 20_000_000, 3: 1_600_000, 2: 160_000 },
    });
    expect(stored?.zeedWinners).toBe(3);
    expect(stored?.confirmedAt).toBe('2026-12-10T18:30:00.000Z');
    expect(published.events).toEqual([{ drawNumber: 2474, status: 'confirmed', previousStatus: null }]);
  });

  it('never fetches a confirmed draw again', async () => {
    await ingest(2474, '2026-12-10T18:30:00Z');
    const requestsBefore = http.requests.length;
    expect(await ingest(2474, '2026-12-11T06:00:00Z')).toEqual({
      drawNumber: 2474,
      outcome: 'already_confirmed',
      status: 'confirmed',
    });
    expect(http.requests.length).toBe(requestsBefore);
    expect(published.events).toHaveLength(1);
  });
});

describe('the 4/3/2-digit Zeed prizes', () => {
  const zeedPrizes = async (drawNumber: number) => (await draws().get(drawNumber))?.result.zeedPrizes;

  it('an older draw gets them from its own page, at its own level', async () => {
    await ingest(2474, '2026-12-10T18:30:00Z');
    // Only the primary site's page of 2473 is saved here, so it's stored as single_source.
    expect((await ingest(2473, '2026-12-10T18:31:00Z')).outcome).toBe('single_source');
    expect((await draws().get(2473))?.result).toEqual(DRAW_2473); // half of what 2474 pays
    // The dividends page only shows the latest draw: not asked again for 2473.
    expect(http.requests.filter((url) => url === RESULTS_URLS.lebanonLottoZeedIndex())).toHaveLength(1);
  });

  it("the newest draw too, when the dividends page can't be read", async () => {
    http.set(RESULTS_URLS.lebanonLottoZeedIndex(), new Error('timeout'));
    const outcome = await ingest(2474, '2026-12-10T18:30:00Z');
    expect(outcome).toMatchObject({ outcome: 'confirmed', detail: { zeedDividendsError: 'timeout' } });
    expect(await zeedPrizes(2474)).toEqual(DRAW_2474.zeedPrizes);
  });

  it('stay unknown when no page has them yet, and the draw is stored all the same', async () => {
    http
      .set(RESULTS_URLS.lebanonLottoZeedIndex(), htmlFixture('lebanon-lotto_zeed_index_2478_UNPUBLISHED.html'))
      .set(RESULTS_URLS.lebanonLotoZeed(2474), htmlFixture('lebanon-loto_zeed_2473.html')); // still the draw before
    const outcome = await ingest(2474, '2026-12-10T18:30:00Z');
    expect(outcome).toMatchObject({
      outcome: 'confirmed',
      detail: { smallZeedPrizes: 'unpublished: page is for draw 2473' },
    });
    expect(await zeedPrizes(2474)).toEqual({ 5: 533_333_333, 4: null, 3: null, 2: null });
  });

  it("already read ones are kept if they can't be read again when the draw is confirmed", async () => {
    secondaryNotYet();
    expect((await ingest(2474, '2026-12-11T06:00:00Z')).outcome).toBe('single_source');

    http = realSitesToday()
      .set(RESULTS_URLS.lebanonLottoZeedIndex(), new Error('timeout'))
      .set(RESULTS_URLS.lebanonLotoZeed(2474), new Error('timeout'));
    container = buildTestContainer({ db: d1.db, http, published });
    expect((await ingest(2474, '2026-12-11T18:00:00Z')).outcome).toBe('confirmed');
    expect(await zeedPrizes(2474)).toEqual(DRAW_2474.zeedPrizes);
  });
});

describe('the unpublished-page trap', () => {
  it('draw 2475 (primary shows the sidebar\'s 2474 balls, secondary empty) is NOT stored', async () => {
    await ingest(2474, '2026-12-10T18:30:00Z');
    const outcome = await ingest(2475, '2026-12-14T18:46:00Z');
    expect(outcome.outcome).toBe('unpublished');
    expect(outcome.status).toBe('pending');
    expect(await draws().get(2475)).toBeNull();
    expect(published.events.map((e) => e.drawNumber)).toEqual([2474]);
  });

  it('even a page WITH prize amounts is rejected if it repeats the previous draw\'s numbers', async () => {
    await ingest(2474, '2026-12-10T18:30:00Z');
    const fake2475 = htmlFixture('lebanon-lotto_draw_2474_published.html').replaceAll(
      'Loto draw 2474, Loto Lebanon 2026-12-10',
      'Loto draw 2475, Loto Lebanon 2026-12-14',
    );
    http.set(RESULTS_URLS.lebanonLottoDraw(2475), fake2475);
    const outcome = await ingest(2475, '2026-12-15T12:00:00Z'); // even past the 12h single-source delay
    expect(outcome.outcome).toBe('unpublished');
    expect(outcome.detail?.sources).toContainEqual({
      source: 'lebanon-lotto',
      status: 'invalid',
      reason: 'same numbers as draw 2474',
    });
    expect(await draws().get(2475)).toBeNull();
  });
});

describe('only one site has it', () => {
  it('waits for the second site for 12 hours, then stores single_source, then upgrades to confirmed', async () => {
    secondaryNotYet();
    expect((await ingest(2474, '2026-12-10T19:00:00Z')).outcome).toBe('waiting_second_source');
    expect(await draws().get(2474)).toBeNull();

    // Draw at 17:30 UTC + 12h = 05:30 UTC next morning.
    expect((await ingest(2474, '2026-12-11T05:29:00Z')).outcome).toBe('waiting_second_source');
    expect(await ingest(2474, '2026-12-11T06:00:00Z')).toMatchObject({ outcome: 'single_source', status: 'single_source' });
    expect((await draws().get(2474))?.status).toBe('single_source');

    // Re-checking without news changes nothing and fires no new event.
    expect((await ingest(2474, '2026-12-11T07:00:00Z')).outcome).toBe('single_source');

    // The second site publishes and agrees.
    http = realSitesToday();
    container = buildTestContainer({ db: d1.db, http, published });
    expect(await ingest(2474, '2026-12-11T18:00:00Z')).toMatchObject({ outcome: 'confirmed', status: 'confirmed' });
    expect(published.events).toEqual([
      { drawNumber: 2474, status: 'single_source', previousStatus: null },
      { drawNumber: 2474, status: 'confirmed', previousStatus: 'single_source' },
    ]);
  });

  it('a site whose Zeed page is still empty can\'t confirm the draw yet', async () => {
    http.set(RESULTS_URLS.lotoLibanaisZeed(2474), htmlFixture('loto-libanais_zeed_2475_UNPUBLISHED.html'));
    expect((await ingest(2474, '2026-12-10T18:30:00Z')).outcome).toBe('waiting_second_source');
    expect((await ingest(2474, '2026-12-11T06:00:00Z')).outcome).toBe('single_source');
  });
});

describe('the sites disagree', () => {
  it('stores nothing, notifies nobody, and logs both versions plus the tie-breaker\'s view', async () => {
    secondaryDisagrees();
    const outcome = await ingest(2474, '2026-12-10T18:30:00Z');
    expect(outcome).toMatchObject({ outcome: 'conflict', status: 'pending' });
    expect(outcome.detail).toMatchObject({
      conflictFields: ['bonus'],
      tieBreaker: { main: [1, 6, 7, 13, 37, 41], bonus: 31, agreesWithPrimary: true, agreesWithSecondary: false },
    });
    expect(await draws().get(2474)).toBeNull();
    expect(published.events).toEqual([]);
    const checks = await container.resolve('drawCheckRepository').recent(5, ['conflict']);
    expect(checks).toHaveLength(1);
  });

  it('takes back a single-source draw that a second site now contradicts', async () => {
    secondaryNotYet();
    await ingest(2474, '2026-12-11T06:00:00Z');
    expect((await draws().get(2474))?.status).toBe('single_source');

    http = realSitesToday();
    container = buildTestContainer({ db: d1.db, http, published });
    secondaryDisagrees();
    const outcome = await ingest(2474, '2026-12-11T18:00:00Z');
    expect(outcome).toMatchObject({ outcome: 'conflict', status: 'pending', detail: { demotedFrom: 'single_source' } });
    expect(await draws().get(2474)).toBeNull();
  });
});

describe('other safety checks', () => {
  it('rejects a page whose date disagrees with the draws index', async () => {
    const wrongDate = htmlFixture('lebanon-lotto_draw_2474_published.html').replaceAll('2026-12-10', '2026-12-11');
    http.set(RESULTS_URLS.lebanonLottoDraw(2474), wrongDate);
    secondaryNotYet();
    const outcome = await ingest(2474, '2026-12-12T12:00:00Z');
    expect(outcome.outcome).toBe('unpublished');
    expect(outcome.detail?.sources).toContainEqual({
      source: 'lebanon-lotto',
      status: 'invalid',
      reason: 'page date 2026-12-11, draws index says 2026-12-10',
    });
  });

  it('both sites failing is a source_error, not "unpublished"', async () => {
    http
      .set(RESULTS_URLS.lebanonLottoDraw(2474), new Error('timeout'))
      .set(RESULTS_URLS.lotoLibanaisLoto(2474), new Error('timeout'));
    expect((await ingest(2474, '2026-12-10T18:30:00Z')).outcome).toBe('source_error');
  });

  it('records every check', async () => {
    await ingest(2475, '2026-12-14T18:00:00Z');
    await ingest(2474, '2026-12-14T18:00:00Z');
    const checks = await container.resolve('drawCheckRepository').recent(10);
    expect(checks.map((c) => `${c.drawNumber}:${c.outcome}`)).toEqual(['2474:confirmed', '2475:unpublished']);
  });
});
