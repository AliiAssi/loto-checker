import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN_EMAIL, type ApiHarness, SCAN_BODY, createApiHarness } from '../helpers/api';
import { buildTestContainer } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { DRAW_2474 } from '../helpers/draws';
import { golden, reads } from '../helpers/vision';

let d1: TestD1;
let api: ApiHarness;
let admin: string;
let customer: { token: string; user: { id: string } };
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(async () => {
  await d1.reset();
  api = await createApiHarness(d1);
  admin = (await api.signIn({ sub: '200', email: ADMIN_EMAIL, name: 'Admin' })).token;
  customer = await api.signIn();
});

const json = async (res: Response) => (await res.json()) as Record<string, any>;
const get = (path: string, token = admin) => api.call(path, { token });

describe('access', () => {
  it('customers cannot open the admin API', async () => {
    const res = await get('/v1/admin/overview', customer.token);
    expect(res.status).toBe(403);
    expect(await json(res)).toMatchObject({ error: { code: 'not_admin' } });
  });

  it('signing out does not leave admin access behind', async () => {
    await api.call('/v1/auth/logout', { method: 'POST', token: admin });
    expect((await get('/v1/admin/overview')).status).toBe(401);
  });
});

describe('sign-ups and activity', () => {
  it('overview counts customers, scans and tickets', async () => {
    await api.call('/v1/scan', { method: 'POST', token: customer.token, body: SCAN_BODY });
    expect(await json(await get('/v1/admin/overview'))).toMatchObject({
      users: { active: 2, pending: 0, blocked: 0 },
      newUsersToday: 2,
      scansToday: 1,
      ticketsWaiting: 1,
      ticketsNeedingConfirm: 0,
      scanCapPerDay: 100,
      signupMode: 'open',
    });
  });

  it('lists customers with their scans today and their last activity', async () => {
    await api.call('/v1/scan', { method: 'POST', token: customer.token, body: SCAN_BODY });
    const { users } = await json(await get('/v1/admin/users'));
    const row = users.find((u: { id: string }) => u.id === customer.user.id);
    expect(row).toMatchObject({ email: 'customer@example.com', tickets: 1, scansToday: 1, status: 'active' });
    expect(row.lastActivityAt).toBeTruthy();
  });

  it('the activity feed shows sign-ups and scans with the numbers read', async () => {
    await api.call('/v1/scan', { method: 'POST', token: customer.token, body: SCAN_BODY });
    const { activity } = await json(await get('/v1/admin/activity?limit=10'));
    expect(activity.map((a: { type: string }) => a.type)).toEqual(['scan', 'signup', 'signup']);
    expect(activity[0]).toMatchObject({
      userId: customer.user.id,
      payload: { drawNumber: 2475, lines: [[7, 13, 21, 26, 33, 40]], zeed: '36679', agreed: true },
    });
    const scans = await json(await get(`/v1/admin/activity?type=scan&userId=${customer.user.id}`));
    expect(scans.activity).toHaveLength(1);
  });

  it('an admin can block and unblock a customer, but not themselves', async () => {
    const blocked = await api.call(`/v1/admin/users/${customer.user.id}/status`, { method: 'POST', token: admin, json: { status: 'blocked' } });
    expect((await json(blocked)).user.status).toBe('blocked');
    const me = (await json(await get('/v1/me'))).user.id;
    expect((await api.call(`/v1/admin/users/${me}/status`, { method: 'POST', token: admin, json: { status: 'blocked' } })).status).toBe(400);
    expect((await api.call('/v1/admin/users/nobody/status', { method: 'POST', token: admin, json: { status: 'active' } })).status).toBe(404);
  });
});

describe('wins', () => {
  it('lists who won, in which draw, how much', async () => {
    const container = buildTestContainer({ db: d1.db, http: api.http, push: api.push, env: api.env });
    await container.resolve('drawRepository').save({
      result: DRAW_2474,
      status: 'confirmed',
      zeedWinners: 3,
      sources: [],
      firstSeenAt: '2026-12-10T18:00:00Z',
      fetchedAt: '2026-12-10T18:00:00Z',
      confirmedAt: '2026-12-10T18:00:00Z',
    });
    const winner = golden({ draw_number: 2474, draw_date: '2026-12-10', sale_date: '2026-12-10', lines: [[41, 37, 13, 7, 6, 2]] });
    api.vision = [reads('groq', 'a', winner), reads('gemini', 'b', winner)];
    await api.call('/v1/scan', { method: 'POST', token: customer.token, body: SCAN_BODY });

    const { wins } = await json(await get('/v1/admin/wins?draw=2474'));
    expect(wins).toEqual([
      expect.objectContaining({
        drawNumber: 2474,
        user: { id: customer.user.id, name: 'Abu Ali', email: 'customer@example.com' },
        verdict: 'won',
        total: '154,171,174 ل.ل.',
        prizes: ['5 أرقام × 1'],
      }),
    ]);
  });
});

describe('problems needing help', () => {
  it('collects AI models on cooldown, results-site trouble and scans no model could read', async () => {
    const container = buildTestContainer({ db: d1.db, http: api.http, push: api.push, env: api.env });
    await container.resolve('providerHealthRepository').recordFailure('groq:a', 'rate_limited', '2999-01-01T00:00:00.000Z', new Date().toISOString());
    await container.resolve('drawCheckRepository').add({
      drawNumber: 2475,
      checkedAt: new Date().toISOString(),
      outcome: 'conflict',
      detail: { conflictFields: ['bonus'] },
    });
    const problems = await json(await get('/v1/admin/problems'));
    expect(problems.aiModelsOnCooldown).toEqual([{ model: 'groq:a', until: '2999-01-01T00:00:00.000Z', lastError: 'rate_limited' }]);
    expect(problems.resultsSiteIssues).toMatchObject([{ drawNumber: 2475, outcome: 'conflict' }]);
    expect(problems.ticketsStuckOnConfirm).toEqual([]);
  });
});
