import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN_EMAIL, ADMIN_TOKEN, type ApiHarness, createApiHarness } from '../helpers/api';
import { buildTestContainer } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { DRAW_2474 } from '../helpers/draws';

const ADMIN_PHONE = 'ExponentPushToken[admin-phone]';
const CUSTOMER_PHONE = 'ExponentPushToken[customer-phone]';
const PICK = { drawNumber: 2474, main: [33, 4, 22, 13, 20, 41] };
const WHY = 'قلال اللي بيلعبوا هالأرقام: الحظ نفسه متل أي ورقة، بس إذا ربحت بتتقاسم الجايزة مع ناس أقل.';

let d1: TestD1;
let api: ApiHarness;
let admin: string;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(async () => {
  await d1.reset();
  api = await createApiHarness(d1);
  admin = (await api.signIn({ sub: '200', email: ADMIN_EMAIL, name: 'Admin' })).token;
  const customer = (await api.signIn()).token;
  await api.call('/v1/push-token', { method: 'POST', token: admin, json: { pushToken: ADMIN_PHONE } });
  await api.call('/v1/push-token', { method: 'POST', token: customer, json: { pushToken: CUSTOMER_PHONE } });
});

const send = (pick: unknown = PICK, token = ADMIN_TOKEN) => api.call('/admin/pick', { method: 'POST', token, json: pick });

const holdDraw2474 = () =>
  buildTestContainer({ db: d1.db, http: api.http }).resolve('drawRepository').save({
    result: DRAW_2474, // 1 6 7 13 37 41
    status: 'confirmed',
    zeedWinners: 0,
    sources: [],
    firstSeenAt: '2026-12-10T18:00:00Z',
    fetchedAt: '2026-12-10T18:00:00Z',
    confirmedAt: '2026-12-10T18:00:00Z',
  });

describe('POST /admin/pick', () => {
  it("goes to the admin's phone only, and says the numbers are not luckier than others", async () => {
    const res = await send();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 1, alreadySent: false });
    expect(api.push.sent).toEqual([
      {
        to: ADMIN_PHONE,
        title: 'أرقام مقترحة لسحب 2474',
        body: `4 13 20 22 33 41\n${WHY}`,
        data: { drawNumber: 2474 },
      },
    ]);
  });

  it('says how good the draw is, when the jackpot is known', async () => {
    const outlooks = [
      [{ level: 'weak', paysBack: 27 }, 'سحب ضعيف، الأحسن تنطر جايزة أكبر: بالمعدّل بيرجع 27 ليرة من كل 100 بعد الضريبة.'],
      [{ level: 'usual', paysBack: 39 }, 'سحب عادي: بالمعدّل بيرجع 39 ليرة من كل 100 بعد الضريبة.'],
      [{ level: 'good', paysBack: 52 }, 'سحب منيح، جايزته الكبيرة عالية: بالمعدّل بيرجع 52 ليرة من كل 100 بعد الضريبة.'],
    ] as const;
    for (const [i, [outlook]] of outlooks.entries()) await send({ ...PICK, drawNumber: 2474 + i, outlook });
    expect(api.push.sent.map((m) => m.body)).toEqual(outlooks.map(([, text]) => `4 13 20 22 33 41\n${text}\n${WHY}`));
  });

  it('sends each draw once, then the next draw again', async () => {
    await send();
    expect(await (await send()).json()).toEqual({ sent: 0, alreadySent: true });
    expect(await (await send({ ...PICK, drawNumber: 2473 })).json()).toEqual({ sent: 0, alreadySent: true });
    expect(await (await send({ ...PICK, drawNumber: 2475 })).json()).toEqual({ sent: 1, alreadySent: false });
    expect(api.push.sent.map((m) => m.data)).toEqual([{ drawNumber: 2474 }, { drawNumber: 2475 }]);
  });

  it('says how the last pick it really sent did', async () => {
    await send();
    await holdDraw2474();
    await send({ ...PICK, drawNumber: 2475, main: [1, 6, 7, 8, 9, 10] });
    expect(api.push.sent[1]?.body).toBe(`1 6 7 8 9 10\nالمرة الماضية: 2 من 6 صح. ${WHY}`);
  });

  it('refuses numbers for a draw that was already held', async () => {
    await holdDraw2474();
    expect((await send()).status).toBe(400);
    expect(api.push.sent).toEqual([]);
  });

  it('can be sent again after the push failed or no phone was there', async () => {
    api.push.failing = true;
    expect(await (await send()).json()).toEqual({ sent: 0, alreadySent: false });
    api.push.failing = false;
    expect(await (await send()).json()).toEqual({ sent: 1, alreadySent: false });

    await api.call('/v1/me', { method: 'PATCH', token: admin, json: { notify: false } });
    expect(await (await send({ ...PICK, drawNumber: 2475 })).json()).toEqual({ sent: 0, alreadySent: false });
  });

  it("drops an uninstalled app's push token", async () => {
    api.push.gone.add(ADMIN_PHONE);
    await send();
    const row = await d1.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE push_token = ?').bind(ADMIN_PHONE).first<{ n: number }>();
    expect(row?.n).toBe(0);
  });

  it('needs the admin token, and refuses impossible numbers', async () => {
    expect((await send(PICK, 'wrong-token-wrong-token')).status).toBe(401);
    for (const bad of [
      { ...PICK, main: [4, 12, 14, 20, 22] },
      { ...PICK, main: [4, 4, 12, 14, 20, 22] },
      { ...PICK, main: [0, 4, 12, 14, 20, 22] },
      { ...PICK, main: [4, 12, 14, 20, 22, 43] },
      { ...PICK, outlook: { level: 'great', paysBack: 90 } },
      null,
    ]) {
      expect((await send(bad)).status).toBe(400);
    }
    expect(api.push.sent).toEqual([]);
  });
});
