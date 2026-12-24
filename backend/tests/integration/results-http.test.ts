import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { Bindings } from '../../src/core/env';
import { RESULTS_URLS } from '../../src/infrastructure/clients/results/results-sources';
import { buildTestContainer } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { type FakeHttpClient, realSitesToday } from '../helpers/fixtures';

let d1: TestD1;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());

const ADMIN_TOKEN = 'test-admin-token-0123456789';
let http: FakeHttpClient;
beforeEach(async () => {
  await d1.reset();
  http = realSitesToday();
});

const app = createApp({ makeContainer: (env) => buildTestContainer({ db: d1.db, http, env }) });
const call = (path: string, init: RequestInit = {}, env: Bindings = { ADMIN_TOKEN }) => app.request(path, init, env);
const asAdmin = (token = ADMIN_TOKEN): RequestInit => ({ method: 'POST', headers: { Authorization: `Bearer ${token}` } });

describe('admin endpoints', () => {
  it('are closed when no ADMIN_TOKEN is configured', async () => {
    const res = await call('/admin/backfill?from=2474&to=2474', asAdmin(), {});
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: 'admin_disabled' } });
  });

  it('refuse a wrong token', async () => {
    const res = await call('/admin/backfill?from=2474&to=2474', asAdmin('wrong-token-wrong-token'));
    expect(res.status).toBe(401);
  });

  it('validate the query', async () => {
    const res = await call('/admin/backfill?from=abc&to=2474', asAdmin());
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'validation_error' } });
    expect((await call('/admin/draw-checks?outcome=bogus', { headers: asAdmin().headers })).status).toBe(400);
  });

  it('a too-short ADMIN_TOKEN is a configuration error, not an open door', async () => {
    const res = await call('/admin/poll', asAdmin('short'), { ADMIN_TOKEN: 'short' });
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ error: { code: 'config_error' } });
  });
});

describe('backfill, then read the draw', () => {
  it('GET /v1/draws/2474 is 404 until it is fetched, then returns display-ready results', async () => {
    const before = await call('/v1/draws/2474');
    expect(before.status).toBe(404);
    expect(await before.json()).toMatchObject({ error: { code: 'draw_not_published' } });

    const backfill = await call('/admin/backfill?from=2474&to=2474', asAdmin());
    expect(backfill.status).toBe(200);
    expect(await backfill.json()).toMatchObject({ outcomes: [{ drawNumber: 2474, outcome: 'confirmed' }] });

    const res = await call('/v1/draws/2474');
    expect(res.status).toBe(200);
    const { draw } = (await res.json()) as { draw: Record<string, unknown> };
    expect(draw).toMatchObject({
      drawNumber: 2474,
      drawDate: '2026-12-10',
      status: 'confirmed',
      statusLabel: 'النتيجة مؤكدة',
      main: [1, 6, 7, 13, 37, 41],
      bonus: 31,
      zeed: '49225',
      zeedWinners: 3,
    });
    expect(draw.lotoPrizes).toEqual([
      { tier: 'T1', label: '6 أرقام', winners: 0, amountLbp: null, amount: null },
      { tier: 'T2', label: '5 أرقام + الرقم الإضافي', winners: 1, amountLbp: 7_485_516_500, amount: '7,485,516,500 ل.ل.' },
      { tier: 'T3', label: '5 أرقام', winners: 23, amountLbp: 154_171_174, amount: '154,171,174 ل.ل.' },
      { tier: 'T4', label: '4 أرقام', winners: 1324, amountLbp: 2_678_200, amount: '2,678,200 ل.ل.' },
      { tier: 'T5', label: '3 أرقام', winners: 21178, amountLbp: 400_000, amount: '400,000 ل.ل.' },
    ]);
    expect(draw.zeedPrizes).toEqual([
      { tier: 5, label: 'كل الأرقام الخمسة', amountLbp: 533_333_333, amount: '533,333,333 ل.ل.' },
      { tier: 4, label: 'آخر 4 أرقام', amountLbp: 20_000_000, amount: '20,000,000 ل.ل.' },
      { tier: 3, label: 'آخر 3 أرقام', amountLbp: 1_600_000, amount: '1,600,000 ل.ل.' },
      { tier: 2, label: 'آخر رقمين', amountLbp: 160_000, amount: '160,000 ل.ل.' },
    ]);

    const latest = await call('/v1/draws/latest');
    expect(((await latest.json()) as { draw: { drawNumber: number } }).draw.drawNumber).toBe(2474);
  });

  it('Zeed prizes that were not read for the draw are null, never filled in', async () => {
    http.set(RESULTS_URLS.lebanonLottoZeedIndex(), new Error('timeout')).set(RESULTS_URLS.lebanonLotoZeed(2474), new Error('timeout'));
    await call('/admin/backfill?from=2474&to=2474', asAdmin());
    const { draw } = (await (await call('/v1/draws/2474')).json()) as {
      draw: { zeedPrizes: { tier: number; amountLbp: number | null; amount: string | null }[] };
    };
    expect(draw.zeedPrizes.map((p) => [p.tier, p.amountLbp, p.amount])).toEqual([
      [5, 533_333_333, '533,333,333 ل.ل.'],
      [4, null, null],
      [3, null, null],
      [2, null, null],
    ]);
  });

  it('the draw checks log is readable by the admin', async () => {
    await call('/admin/poll', asAdmin());
    const res = await call('/admin/draw-checks?limit=5', { headers: asAdmin().headers });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { checks: unknown[] }).checks.length).toBeGreaterThan(0);
  });
});
