import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/application/exceptions';
import { ResultsPollingService } from '../../src/application/services/results-polling.service';
import type { AppContainer } from '../../src/core/registry';
import { RESULTS_URLS } from '../../src/infrastructure/clients/results/results-sources';
import { buildTestContainer, RecordingPublishedHandler } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { type FakeHttpClient, htmlFixture, realSitesToday } from '../helpers/fixtures';

let d1: TestD1;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());

let http: FakeHttpClient;
let container: AppContainer;
beforeEach(async () => {
  await d1.reset();
  http = realSitesToday();
  container = buildTestContainer({ db: d1.db, http, published: new RecordingPublishedHandler() });
});

const polling = () => container.resolve('resultsPollingService');
const at = (iso: string) => new Date(iso);
const summary = (outcomes: { drawNumber: number; outcome: string }[]) => outcomes.map((o) => `${o.drawNumber}:${o.outcome}`);

describe('poll', () => {
  it('on an empty database: loads the draws index, then fetches the latest listed draw', async () => {
    const report = await polling().poll(at('2026-12-14T17:00:00Z')); // Monday 19:00 Beirut, before the draw
    expect(http.requests[0]).toBe(RESULTS_URLS.lebanonLottoDrawsIndex(2026));
    expect(report.targets).toEqual([2474]);
    expect(summary(report.outcomes)).toEqual(['2474:confirmed']);
  });

  it('checks the next draw only once its time has passed (19:30 Beirut = 17:30 UTC in winter)', async () => {
    await polling().poll(at('2026-12-14T17:00:00Z'));
    http.requests.length = 0;
    expect((await polling().poll(at('2026-12-14T17:29:00Z'))).targets).toEqual([]);
    expect(http.requests).toEqual([]); // nothing due, nothing fetched

    const report = await polling().poll(at('2026-12-14T17:40:00Z'));
    expect(report.targets).toEqual([2475]);
    expect(summary(report.outcomes)).toEqual(['2475:unpublished']); // the sidebar trap, rejected
  });

  it('keeps checking a late draw on the following days (holidays move draws, e.g. to Tuesday)', async () => {
    await polling().poll(at('2026-12-14T17:00:00Z'));
    expect((await polling().poll(at('2026-12-15T18:00:00Z'))).targets).toEqual([2475]);
  });

  it('does nothing on a day with no draw due', async () => {
    await polling().poll(at('2026-12-14T17:00:00Z'));
    http.requests.length = 0;
    expect((await polling().poll(at('2026-12-12T18:00:00Z'))).targets).toEqual([]); // Saturday
    expect(http.requests).toEqual([]);
  });

  it('re-checks single-source draws until a second site confirms them', async () => {
    http
      .set(RESULTS_URLS.lotoLibanaisLoto(2474), htmlFixture('loto-libanais_loto_2475_UNPUBLISHED.html'))
      .set(RESULTS_URLS.lotoLibanaisZeed(2474), htmlFixture('loto-libanais_zeed_2475_UNPUBLISHED.html'));
    expect(summary((await polling().poll(at('2026-12-11T06:00:00Z'))).outcomes)).toEqual(['2474:single_source']);

    http
      .set(RESULTS_URLS.lotoLibanaisLoto(2474), htmlFixture('loto-libanais_loto_2474.html'))
      .set(RESULTS_URLS.lotoLibanaisZeed(2474), htmlFixture('loto-libanais_zeed_2474.html'));
    const report = await polling().poll(at('2026-12-11T18:00:00Z'));
    expect(report.targets).toContain(2474);
    expect(summary(report.outcomes)).toContain('2474:confirmed');
  });
});

describe('maintain (nightly)', () => {
  it('refreshes the index, fills the 3 newest missing draws, and prunes old checks', async () => {
    await container
      .resolve('drawCheckRepository')
      .add({ drawNumber: 2400, checkedAt: '2026-08-01T00:00:00.000Z', outcome: 'unpublished' });

    const report = await polling().maintain(at('2026-12-15T02:30:00Z'));
    expect(report.calendarEntries).toBe(95);
    // 2474: both sites; 2473: only the primary page is saved → single source (long past 12h);
    // 2472: no saved pages at all → source error.
    expect(summary(report.backfilled)).toEqual(['2474:confirmed', '2473:single_source', '2472:source_error']);
    expect(report.prunedChecks).toBe(1);
  });

  it('also re-checks older unconfirmed draws, oldest first', async () => {
    await polling().backfill(2473, 2473, at('2026-12-15T02:00:00Z')); // single source: no secondary page saved
    const report = await polling().maintain(at('2026-12-15T02:30:00Z'));
    expect(report.backfilled.map((o) => o.drawNumber)).toEqual([2474, 2472, 2471, 2473]);
  });
});

describe('pacing', () => {
  it('pauses between draws when fetching several (loto-libanais.com throttles bursts)', async () => {
    const pauses: number[] = [];
    const service = new ResultsPollingService({
      ingest: container.resolve('drawIngestService'),
      draws: container.resolve('drawRepository'),
      calendar: container.resolve('drawCalendarRepository'),
      checks: container.resolve('drawCheckRepository'),
      index: container.resolve('drawsIndexSource'),
      onPublished: container.resolve('drawPublishedHandler'),
      config: { ...container.resolve('config').results, pacingMs: 2000 },
      logger: container.resolve('logger'),
      sleep: async (ms) => {
        pauses.push(ms);
      },
    });
    await service.backfill(2472, 2474, at('2026-12-15T10:00:00Z'));
    expect(pauses).toEqual([2000, 2000]);
  });
});

describe('backfill (admin)', () => {
  it('fetches a range of draws, loading the index first if needed', async () => {
    const outcomes = await polling().backfill(2473, 2474, at('2026-12-15T10:00:00Z'));
    expect(summary(outcomes)).toEqual(['2473:single_source', '2474:confirmed']);
    expect(http.requests).toContain(RESULTS_URLS.lebanonLottoDrawsIndex(2026));
  });

  it.each([
    [2400, 2410, /at most 8 draws/],
    [2475, 2474, /from ≤ to/],
    [0, 3, /from ≤ to/],
  ])('rejects the range %i–%i', async (from, to, message) => {
    await expect(polling().backfill(from, to, at('2026-12-15T10:00:00Z'))).rejects.toThrow(message);
    await expect(polling().backfill(from, to, at('2026-12-15T10:00:00Z'))).rejects.toBeInstanceOf(ValidationError);
  });
});
