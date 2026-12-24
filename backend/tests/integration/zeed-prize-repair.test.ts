import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ZeedPrizeRepairReport } from '../../src/application/services_interfaces/zeed-prize-repair.service.interface';
import type { AppContainer } from '../../src/core/registry';
import { AMOUNT_UNKNOWN_AR } from '../../src/domain/display-ar';
import type { DrawResult } from '../../src/domain/types';
import { RESULTS_URLS } from '../../src/infrastructure/clients/results/results-sources';
import type { StoredDraw } from '../../src/infrastructure/models/draw.model';
import type { TicketResult, TicketResultRow } from '../../src/infrastructure/models/ticket.model';
import { ADMIN_EMAIL, ADMIN_TOKEN, type ApiHarness, SCAN_BODY, createApiHarness } from '../helpers/api';
import { buildTestContainer } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { DRAW_2473, DRAW_2474, FULL_ZEED, withoutSmallZeed } from '../helpers/draws';
import { htmlFixture } from '../helpers/fixtures';
import { golden, reads } from '../helpers/vision';

let d1: TestD1;
let api: ApiHarness;
let container: AppContainer;
let token: string;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(async () => {
  await d1.reset();
  api = await createApiHarness(d1);
  container = buildTestContainer({ db: d1.db, http: api.http, push: api.push, env: api.env });
  ({ token } = await api.signIn());
  await api.call('/v1/push-token', { method: 'POST', token, json: { pushToken: 'ExponentPushToken[dad-phone]' } });
});

const json = async (res: Response) => (await res.json()) as Record<string, any>;
const request = (query: string, as = ADMIN_TOKEN) => api.call(`/admin/repair-zeed-prizes?${query}`, { method: 'POST', token: as });
const repair = async (query: string) => (await json(await request(query))) as ZeedPrizeRepairReport;

const stored = (result: DrawResult): StoredDraw => ({
  result,
  status: 'confirmed',
  zeedWinners: 2,
  sources: [{ source: 'lebanon-lotto', status: 'published' }],
  firstSeenAt: '2026-12-14T18:00:00.000Z',
  fetchedAt: '2026-12-14T18:00:00.000Z',
  confirmedAt: '2026-12-14T18:00:00.000Z',
});
const save = (result: DrawResult) => container.resolve('drawRepository').save(stored(result));
const resultRows = async () => (await d1.db.prepare('SELECT * FROM ticket_results ORDER BY ticket_id').all<TicketResultRow>()).results;

/** A ticket for this draw, its result stored the way it used to be: with the full-level prizes, whatever the draw. */
async function checkedTheOldWay(draw: DrawResult, line: number[], zeed: string): Promise<string> {
  const { drawNumber, drawDate } = draw;
  const reading = golden({ draw_number: drawNumber, draw_date: drawDate, sale_date: drawDate, lines: [line], zeed });
  api.vision = [reads('groq', 'a', reading), reads('gemini', 'b', reading)];
  const { ticket } = await json(await api.call('/v1/scan', { method: 'POST', token, body: SCAN_BODY }));

  const results = container.resolve('ticketResultRepository');
  const current = (await results.forTickets([ticket.id])).get(ticket.id)?.[0] as TicketResult;
  const { result } = container.resolve('matchingService').check({
    lines: [line],
    zeed,
    ticketVerified: true,
    drawNumber,
    drawDate,
    draw: { status: 'confirmed', result: { ...draw, zeedPrizes: { 5: draw.zeedPrizes[5], ...FULL_ZEED } } },
  });
  if (!result) throw new Error('expected a result');
  await results.upsert({ ...current, totalLbp: result.totalLbp, totalKnown: result.totalKnown, result });
  return ticket.id;
}

/** 4 numbers of draw 2473 (2,244,605) and its last 3 Zeed digits: 800,000 in that draw, 1,600,000 the old way. */
const winIn2473 = () => checkedTheOldWay(DRAW_2473, [1, 2, 4, 11, 20, 21], '00342');

const listTotal = async () => (await json(await api.call('/v1/tickets', { token }))).tickets[0].outcome.total;
const ticketScreen = async (id: string) => (await json(await api.call(`/v1/tickets/${id}`, { token }))).ticket;

describe('POST /admin/repair-zeed-prizes', () => {
  it('without apply=true it only reports what would change', async () => {
    await save(withoutSmallZeed(DRAW_2473));
    const ticketId = await winIn2473();
    const before = await resultRows();

    expect(await repair('from=2473&to=2473')).toEqual({
      applied: false,
      draws: [
        {
          drawNumber: 2473,
          amounts: 'read',
          zeedPrizes: DRAW_2473.zeedPrizes,
          results: [{ ticketId, beforeLbp: 3_844_605, afterLbp: 3_044_605 }],
        },
      ],
    });
    expect(await container.resolve('drawRepository').get(2473)).toEqual(stored(withoutSmallZeed(DRAW_2473)));
    expect(await resultRows()).toEqual(before);
  });

  it('with apply=true it fills in the draw and corrects the win everywhere, without a push', async () => {
    await save(withoutSmallZeed(DRAW_2473));
    const ticketId = await winIn2473();
    const [before] = await resultRows();
    expect(await listTotal()).toBe('3,844,605 ل.ل.');

    expect(await repair('from=2473&to=2473&apply=true')).toMatchObject({ applied: true, draws: [{ amounts: 'read' }] });

    expect(await container.resolve('drawRepository').get(2473)).toEqual(stored(DRAW_2473));
    const [after] = await resultRows();
    expect(after).toEqual({ ...before, total_lbp: 3_044_605, result_json: after?.result_json }); // when it was checked and told: as before
    expect(JSON.parse(after?.result_json ?? '')).toMatchObject({ totalLbp: 3_044_605, zeed: { amountLbp: 800_000 } });

    expect(await listTotal()).toBe('3,044,605 ل.ل.');
    expect((await ticketScreen(ticketId)).headline.amount).toBe('3,044,605 ل.ل.');
    const admin = await api.signIn({ sub: '200', email: ADMIN_EMAIL, name: 'Admin' });
    expect((await json(await api.call('/v1/admin/wins', { token: admin.token }))).wins[0].total).toBe('3,044,605 ل.ل.');
    expect(api.push.sent).toEqual([]);
  });

  it('is safe to run again: nothing is read or changed the second time', async () => {
    await save(withoutSmallZeed(DRAW_2473));
    await winIn2473();
    await repair('from=2473&to=2473&apply=true');
    api.http.requests.length = 0;
    expect(await repair('from=2473&to=2473&apply=true')).toMatchObject({ draws: [{ amounts: 'known', results: [] }] });
    expect(api.http.requests).toEqual([]);
  });

  it("while a draw's amounts can't be read, its wins lose the wrong total, and get the right one later", async () => {
    await save(withoutSmallZeed(DRAW_2473));
    const ticketId = await winIn2473();
    api.http.set(RESULTS_URLS.lebanonLotoZeed(2473), new Error('timeout'));
    expect(await repair('from=2473&to=2473&apply=true')).toMatchObject({
      draws: [{ amounts: 'unknown', reason: 'fetch failed: timeout', results: [{ ticketId, beforeLbp: 3_844_605, afterLbp: null }] }],
    });
    expect(await listTotal()).toBe(AMOUNT_UNKNOWN_AR);

    api.http.set(RESULTS_URLS.lebanonLotoZeed(2473), htmlFixture('lebanon-loto_zeed_2473.html'));
    expect(await repair('from=2473&to=2473&apply=true')).toMatchObject({
      draws: [{ amounts: 'read', results: [{ ticketId, beforeLbp: null, afterLbp: 3_044_605 }] }],
    });
    expect(await listTotal()).toBe('3,044,605 ل.ل.');
  });

  it('leaves right results alone: a full-level draw, a losing ticket, a win without small Zeed prizes', async () => {
    await save(withoutSmallZeed(DRAW_2474));
    await checkedTheOldWay(DRAW_2474, [1, 6, 7, 13, 2, 3], '11225'); // 4 numbers and the last 3 digits
    await checkedTheOldWay(DRAW_2474, [2, 3, 4, 5, 8, 9], '00000'); // nothing
    await checkedTheOldWay(DRAW_2474, [1, 6, 7, 2, 3, 4], '49225'); // 3 numbers and all 5 digits
    const before = await resultRows();
    expect(await repair('from=2474&to=2474&apply=true')).toMatchObject({ draws: [{ amounts: 'read', results: [] }] });
    expect(await resultRows()).toEqual(before);
  });

  it('takes several draws at once, each at its own level, and says which ones are not stored', async () => {
    await save(withoutSmallZeed(DRAW_2473));
    await save(withoutSmallZeed(DRAW_2474));
    const { draws } = await repair('from=2472&to=2474');
    expect(draws).toEqual([
      { drawNumber: 2472, amounts: 'not_stored', zeedPrizes: null, results: [] },
      { drawNumber: 2473, amounts: 'read', zeedPrizes: DRAW_2473.zeedPrizes, results: [] },
      { drawNumber: 2474, amounts: 'read', zeedPrizes: DRAW_2474.zeedPrizes, results: [] },
    ]);
  });

  it('refuses a wrong token, a bad range, more draws than a request can handle, and an unclear apply', async () => {
    expect((await request('from=2473&to=2473', 'wrong-token-wrong-token')).status).toBe(401);
    expect((await request('from=2474&to=2473')).status).toBe(400);
    expect((await request('from=2466&to=2474')).status).toBe(400); // 9 draws
    expect((await request('from=2473&to=2473&apply=maybe')).status).toBe(400);
  });
});

describe('before the repair has run', () => {
  it("the ticket screen already shows no amount that wasn't read, in its headline as in its details", async () => {
    await save(withoutSmallZeed(DRAW_2473));
    const ticket = await ticketScreen(await winIn2473());
    expect(ticket.outcome.total).toBe(AMOUNT_UNKNOWN_AR);
    expect(ticket.headline).toMatchObject({ verdict: 'won', amount: AMOUNT_UNKNOWN_AR, amountUsdApprox: null });
    expect(ticket.draws[0].display.total).toBe(AMOUNT_UNKNOWN_AR);
  });
});

describe('correcting stored amounts', () => {
  it('never overwrites a result that was checked again meanwhile, or brings back a deleted one', async () => {
    await save(withoutSmallZeed(DRAW_2473));
    const ticketId = await winIn2473();
    const results = container.resolve('ticketResultRepository');
    const [read] = await results.winsForDraw(2473);
    if (!read) throw new Error('expected a stored win');

    await results.upsert({ ...read, totalLbp: 111, checkedAt: '2026-12-25T10:00:00.000Z' });
    await results.updateAmounts([{ ...read, totalLbp: 222 }]);
    expect((await resultRows())[0]?.total_lbp).toBe(111);

    await results.deleteForTicket(ticketId);
    await results.updateAmounts([{ ...read, totalLbp: 222 }]);
    expect(await resultRows()).toEqual([]);
  });
});
