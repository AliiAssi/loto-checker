import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AppContainer } from '../../src/core/registry';
import { AMOUNT_UNKNOWN_AR } from '../../src/domain/display-ar';
import type { SmallZeedPrizes } from '../../src/domain/types';
import type { StoredDraw } from '../../src/infrastructure/models/draw.model';
import { type ApiHarness, SCAN_BODY, createApiHarness } from '../helpers/api';
import { buildTestContainer } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { DRAW_2474, HALF_ZEED } from '../helpers/draws';
import { golden, reads } from '../helpers/vision';

let d1: TestD1;
let api: ApiHarness;
let container: AppContainer;
let token: string;
let ticketId: string;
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
  ticketId = ((await (await api.call('/v1/scan', { method: 'POST', token, body: SCAN_BODY })).json()) as { ticket: { id: string } }).ticket.id;
});

const json = async (res: Response) => (await res.json()) as Record<string, any>;
const ticket = async () => (await json(await api.call(`/v1/tickets/${ticketId}`, { token }))).ticket;
const bodies = () => api.push.sent.map((m) => m.body);

// A made-up result for draw 2475 (the real one isn't published yet), in which the golden
// ticket (07 13 21 26 33 40, Zeed 36679) matches 4 numbers and the last 3 Zeed digits.
const WIN_2475 = { main: [1, 7, 13, 21, 26, 42], bonus: 5, zeed: '99679' };
const LOSS_2475 = { main: [1, 2, 3, 4, 5, 6], bonus: 8, zeed: '11111' };

/** small: the 4/3/2-digit Zeed prizes, or null when they couldn't be read. */
function draw2475(numbers: typeof WIN_2475, status: StoredDraw['status'], small: SmallZeedPrizes | null): StoredDraw {
  return {
    result: {
      ...DRAW_2474,
      drawNumber: 2475,
      drawDate: '2026-12-14',
      numbers,
      zeedPrizes: { 5: null, 4: null, 3: null, 2: null, ...small },
    },
    status,
    zeedWinners: 0,
    sources: [],
    firstSeenAt: '2026-12-14T18:00:00Z',
    fetchedAt: '2026-12-14T18:00:00Z',
    confirmedAt: status === 'confirmed' ? '2026-12-14T18:00:00Z' : null,
  };
}

async function publish(
  numbers: typeof WIN_2475,
  status: StoredDraw['status'],
  previous: StoredDraw['status'] | null = null,
  small: SmallZeedPrizes | null = HALF_ZEED,
) {
  const draw = draw2475(numbers, status, small);
  await container.resolve('drawRepository').save(draw);
  await container.resolve('drawPublishedHandler').onDrawPublished(draw, previous, new Date('2026-12-14T18:30:00Z'));
}

describe('when the draw is published', () => {
  it('a winning ticket gets its result and a push: "مبروك! ورقتك ربحت"', async () => {
    await publish(WIN_2475, 'confirmed');
    expect(api.push.sent).toEqual([
      {
        to: 'ExponentPushToken[dad-phone]',
        title: 'فحص اللوتو',
        body: '🎉 مبروك! ورقتك ربحت بسحب 2475',
        data: { ticketId, drawNumber: 2475 },
      },
    ]);
    const t = await ticket();
    expect(t).toMatchObject({ status: 'checked', outcome: { verdict: 'won', total: '3,478,200 ل.ل.' } }); // 2,678,200 + 800,000
    expect(t.draws[0].display.lines[0].matched).toEqual([7, 13, 21, 26]);
  });

  it('a win whose Zeed amount was not read: the win is announced, with no total on any screen', async () => {
    await publish(WIN_2475, 'confirmed', null, null);
    expect(bodies()).toEqual(['🎉 مبروك! ورقتك ربحت بسحب 2475']);
    const t = await ticket();
    expect(t).toMatchObject({
      outcome: { verdict: 'won', total: AMOUNT_UNKNOWN_AR },
      headline: { verdict: 'won', label: 'ربحت', amount: AMOUNT_UNKNOWN_AR, amountUsdApprox: null },
    });
    expect(t.draws[0].display).toMatchObject({
      lines: [{ prizes: [{ amount: '2,678,200 ل.ل.' }] }],
      zeedResult: { prizes: [{ label: 'آخر 3 أرقام', amount: AMOUNT_UNKNOWN_AR }] },
      total: AMOUNT_UNKNOWN_AR,
      totalUsdApprox: null,
    });
    const { tickets } = await json(await api.call('/v1/tickets', { token }));
    expect(tickets[0].outcome.total).toBe(AMOUNT_UNKNOWN_AR);
  });

  it('a losing ticket: "ما في ربح هالمرة", once the result is confirmed', async () => {
    await publish(LOSS_2475, 'confirmed');
    expect(bodies()).toEqual(['نتيجة سحب 2475 طلعت — ما في ربح هالمرة']);
    expect((await ticket()).outcome).toMatchObject({ verdict: 'not_won', label: 'ما ربحت' });
  });

  it('single source first: "looks like you won (not confirmed)", then "you won", then nothing more', async () => {
    await publish(WIN_2475, 'single_source');
    expect(bodies()).toEqual(['🎉 شكلك ربحت بسحب 2475 — النتيجة غير مؤكدة بعد']);
    expect((await ticket()).status).toBe('waiting_draw'); // not final yet

    await publish(WIN_2475, 'confirmed', 'single_source');
    expect(bodies()).toEqual(['🎉 شكلك ربحت بسحب 2475 — النتيجة غير مؤكدة بعد', '🎉 مبروك! ورقتك ربحت بسحب 2475']);
    expect((await ticket()).status).toBe('checked');
  });

  it('single source with no win sends nothing until it is confirmed (never an unconfirmed "you lost")', async () => {
    await publish(LOSS_2475, 'single_source');
    expect(api.push.sent).toEqual([]);
    expect((await ticket()).draws[0].display.banner).toBe('نتيجة غير مؤكدة بعد — منتأكد ومنخبرك');
    await publish(LOSS_2475, 'confirmed', 'single_source');
    expect(bodies()).toEqual(['نتيجة سحب 2475 طلعت — ما في ربح هالمرة']);
  });

  it('a withdrawn single-source draw takes back the result and tells whoever was told they won', async () => {
    await publish(WIN_2475, 'single_source');
    await container.resolve('drawRepository').delete(2475);
    await container.resolve('drawPublishedHandler').onDrawWithdrawn(2475, new Date('2026-12-15T10:00:00Z'));
    expect(bodies().at(-1)).toBe('⚠️ نتيجة سحب 2475 عم نتأكّد منها من جديد — منبعتلك خبر لما تتأكّد');
    const t = await ticket();
    expect(t.outcome).toBeNull();
    expect(t.draws[0].verdict).toBe('waiting');
  });

  it('no push when notifications are off, but the result is there', async () => {
    await api.call('/v1/me', { method: 'PATCH', token, json: { notify: false } });
    await publish(WIN_2475, 'confirmed');
    expect(api.push.sent).toEqual([]);
    expect((await ticket()).outcome.verdict).toBe('won');
  });

  it('an uninstalled app\'s push token is dropped', async () => {
    api.push.gone.add('ExponentPushToken[dad-phone]');
    await publish(WIN_2475, 'confirmed');
    const row = await d1.db.prepare('SELECT push_token FROM sessions').first<{ push_token: string | null }>();
    expect(row?.push_token).toBeNull();
    const failed = await container.resolve('activityService').list({ limit: 5, type: 'notify_failed' });
    expect(failed).toHaveLength(1);
  });
});

describe('end to end through the real results pipeline', () => {
  it('a ticket waiting on draw 2474 is checked and notified when the cron fetches 2474 from the (saved) sites', async () => {
    api.vision = [
      reads('groq', 'a', golden({ draw_number: 2474, draw_date: '2026-12-10', sale_date: '2026-12-10' })),
      reads('gemini', 'b', golden({ draw_number: 2474, draw_date: '2026-12-10', sale_date: '2026-12-10' })),
    ];
    const waiting = (await json(await api.call('/v1/scan', { method: 'POST', token, body: SCAN_BODY }))).ticket;
    expect(waiting.status).toBe('waiting_draw');

    const outcomes = await container.resolve('resultsPollingService').backfill(2474, 2474, new Date('2026-12-10T18:30:00Z'));
    expect(outcomes.map((o) => o.outcome)).toEqual(['confirmed']);

    // The golden lines match only 07 and 13 of draw 2474: no win.
    expect(bodies()).toEqual(['نتيجة سحب 2474 طلعت — ما في ربح هالمرة']);
    const t = (await json(await api.call(`/v1/tickets/${waiting.id}`, { token }))).ticket;
    expect(t).toMatchObject({ status: 'checked', outcome: { verdict: 'not_won' } });
    expect(t.draws[0].display.lines[0].matched).toEqual([7, 13]);
  });
});
