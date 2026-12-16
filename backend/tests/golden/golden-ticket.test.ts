import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RESULTS_URLS } from '../../src/infrastructure/clients/results/results-sources';
import { buildTestContainer } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { GOLDEN_TICKET } from '../helpers/draws';
import { HTML_FIXTURES_DIR, htmlFixture, realSitesToday } from '../helpers/fixtures';

// The golden end-to-end test: the real ticket photo for draw 2475 (line 07 13 21 26 33 40, Zeed 36679).
// Before draw 2475 is published it must give "waiting". Once the published pages are saved as
// fixtures (and the expected result written in tickets/expected.json), the second test runs.

const PUBLISHED_2475 = {
  primary: 'lebanon-lotto_draw_2475_published.html',
  secondaryLoto: 'loto-libanais_loto_2475.html',
  secondaryZeed: 'loto-libanais_zeed_2475.html',
};
const have2475 = Object.values(PUBLISHED_2475).every((f) => existsSync(HTML_FIXTURES_DIR + f));
const EXPECTED_JSON = new URL('../fixtures/tickets/expected.json', import.meta.url);

let d1: TestD1;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());

const golden = (drawStatus: 'pending' | 'confirmed', container: ReturnType<typeof buildTestContainer>, draw: unknown) =>
  container.resolve('matchingService').check({
    lines: GOLDEN_TICKET.lines.map((l) => [...l]),
    zeed: GOLDEN_TICKET.zeed,
    ticketVerified: true,
    drawNumber: 2475,
    drawDate: '2026-12-14',
    draw: drawStatus === 'pending' ? null : (draw as never),
  });

describe('golden ticket: draw 2475', () => {
  it('before the draw is published: waiting, with the draw day and time', async () => {
    await d1.reset();
    const container = buildTestContainer({ db: d1.db, http: realSitesToday() });
    const polling = container.resolve('resultsPollingService');
    await polling.backfill(2474, 2475, new Date('2026-12-14T18:46:00Z')); // 20:46 Beirut on draw night
    expect(await container.resolve('drawRepository').get(2475)).toBeNull();

    const out = golden('pending', container, null);
    expect(out.verdict).toBe('waiting');
    expect(out.display.banner).toBe('السحب يوم الاثنين 14/12 الساعة 7:30 المسا — منبعتلك خبر لما تطلع النتيجة');
  });

  it.skipIf(!have2475)('after the draw is published: the right result', async () => {
    await d1.reset();
    const http = realSitesToday()
      .set(RESULTS_URLS.lebanonLottoDraw(2475), htmlFixture(PUBLISHED_2475.primary))
      .set(RESULTS_URLS.lotoLibanaisLoto(2475), htmlFixture(PUBLISHED_2475.secondaryLoto))
      .set(RESULTS_URLS.lotoLibanaisZeed(2475), htmlFixture(PUBLISHED_2475.secondaryZeed));
    const container = buildTestContainer({ db: d1.db, http });
    const outcomes = await container.resolve('resultsPollingService').backfill(2474, 2475, new Date('2026-12-15T06:00:00Z'));
    expect(outcomes.map((o) => o.outcome)).toEqual(['confirmed', 'confirmed']);

    const stored = await container.resolve('drawRepository').get(2475);
    const out = golden('confirmed', container, { status: 'confirmed', result: stored?.result });
    expect(['won', 'not_won']).toContain(out.verdict);

    if (existsSync(EXPECTED_JSON)) {
      const expected = JSON.parse(readFileSync(EXPECTED_JSON, 'utf8')).tickets[0].expected_result;
      if (expected) expect({ verdict: out.verdict, totalLbp: out.result?.totalLbp }).toEqual(expected);
    }
  });
});
