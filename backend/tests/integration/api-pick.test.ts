import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { NextPickDto, PicksDto } from '../../src/application/dto/api.dto';
import { beirutDay } from '../../src/domain/schedule';
import type { DrawResult } from '../../src/domain/types';
import type { User } from '../../src/infrastructure/models/user.model';
import { ADMIN_EMAIL, ADMIN_TOKEN, type ApiHarness, createApiHarness } from '../helpers/api';
import { buildTestContainer } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { DRAW_2473, DRAW_2474 } from '../helpers/draws';
import { PICK_WORKFLOW } from '../helpers/github';

const FRIEND = 'friend@example.com';
const PHONE = 'ExponentPushToken[friend-phone]';
const PICK = { drawNumber: 2474, main: [33, 4, 22, 13, 20, 41], priceLbp: 100_000 };
const JACKPOT = { jackpotLbp: 121_000_000_000, goodFromLbp: 160_400_000_000 };
const USUAL = { level: 'usual', paysBack: 39, ...JACKPOT };
const NOTE = 'الحظ نفسه متل أي ورقة. بس قلال بيلعبوا هالأرقام، فإذا ربحت بتتقاسم الجايزة مع ناس أقل.';

let d1: TestD1;
let api: ApiHarness;
let friend: string;
let run: string;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(async () => {
  await d1.reset();
  api = await createApiHarness(d1, { PICK_EMAILS: FRIEND });
  run = await api.github.token();
  friend = await withPhone(PHONE, { sub: '300', email: FRIEND });
});

/** Signs in on a phone, with notifications on. */
async function withPhone(pushToken: string, claims?: Record<string, unknown>): Promise<string> {
  const { token } = await api.signIn(claims);
  await api.call('/v1/push-token', { method: 'POST', token, json: { pushToken } });
  return token;
}

const services = () => buildTestContainer({ db: d1.db, http: api.http, push: api.push, env: api.env });

const send = (pick: unknown = PICK, token = run) => api.call('/automation/pick', { method: 'POST', token, json: pick });

const hold = (result: DrawResult, status: 'confirmed' | 'single_source' = 'confirmed') =>
  services().resolve('drawRepository').save({
    result,
    status,
    zeedWinners: 0,
    sources: [],
    firstSeenAt: '2026-12-10T18:00:00Z',
    fetchedAt: '2026-12-10T18:00:00Z',
    confirmedAt: '2026-12-10T18:00:00Z',
  });

/** The numbers on this account's home page. */
const homePick = async (token: string) => ((await (await api.call('/v1/pick', { token })).json()) as { pick: NextPickDto | null }).pick;

describe('POST /automation/pick', () => {
  it('goes to the admins and PICK_EMAILS only, and says the numbers are not luckier than others', async () => {
    await withPhone('ExponentPushToken[admin-phone]', { sub: '200', email: ADMIN_EMAIL });
    await withPhone('ExponentPushToken[customer-phone]');
    const res = await send();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 2, alreadySent: false });
    expect(api.push.sent.map((m) => m.to).sort()).toEqual(['ExponentPushToken[admin-phone]', PHONE]);
    expect(api.push.sent[0]).toMatchObject({
      title: 'أرقام مقترحة لسحب 2474',
      body: `4 13 20 22 33 41\n${NOTE}`,
      data: { drawNumber: 2474 },
    });
  });

  it("does not reach a password account that only claims somebody's email", async () => {
    api = await createApiHarness(d1, { PICK_EMAILS: 'claimed@example.com', PASSWORD_PEPPER: 'p'.repeat(32) });
    const signUp = { name: 'X', email: 'claimed@example.com', password: 'a long password 1', platform: 'android', acceptedPrivacy: true };
    const { token } = (await (await api.call('/v1/auth/signup', { method: 'POST', json: signUp })).json()) as { token: string };
    const res = await api.call('/v1/push-token', { method: 'POST', token, json: { pushToken: 'ExponentPushToken[claimed]' } });
    expect(res.status).toBe(200);
    await hold({ ...DRAW_2473, drawDate: beirutDay(new Date()) });
    expect(await (await send(PICK, await api.github.token())).json()).toEqual({ sent: 0, alreadySent: false });
    expect(await homePick(token)).toBeNull();
  });

  it('says how good the draw is, when the jackpot is known', async () => {
    const outlooks = [
      [{ ...JACKPOT, level: 'weak', paysBack: 27 }, 'سحب ضعيف، الأحسن تنطر جايزة أكبر: بالمعدّل بيرجع 27 ليرة من كل 100 بعد الضريبة.'],
      [USUAL, 'سحب عادي: بالمعدّل بيرجع 39 ليرة من كل 100 بعد الضريبة.'],
      [{ ...JACKPOT, level: 'good', paysBack: 52 }, 'سحب منيح، جايزته الكبيرة عالية: بالمعدّل بيرجع 52 ليرة من كل 100 بعد الضريبة.'],
    ] as const;
    for (const [i, [outlook]] of outlooks.entries()) await send({ ...PICK, drawNumber: 2474 + i, outlook });
    expect(api.push.sent.map((m) => m.body)).toEqual(outlooks.map(([, text]) => `4 13 20 22 33 41\n${text}\n${NOTE}`));
  });

  it('sends each draw once, then the next draw again', async () => {
    await send();
    expect(await (await send()).json()).toEqual({ sent: 0, alreadySent: true });
    expect(await (await send({ ...PICK, drawNumber: 2475 })).json()).toEqual({ sent: 1, alreadySent: false });
    expect(api.push.sent.map((m) => m.data)).toEqual([{ drawNumber: 2474 }, { drawNumber: 2475 }]);
  });

  it('says how the last pick it really sent did', async () => {
    await send();
    await hold(DRAW_2474); // 1 6 7 13 37 41
    await send({ ...PICK, drawNumber: 2475, main: [1, 6, 7, 8, 9, 10] });
    expect(api.push.sent[1]?.body).toBe(`1 6 7 8 9 10\nالمرة الماضية: 2 من 6 صح. ${NOTE}`);
  });

  it('refuses numbers for a draw that was already held', async () => {
    await hold(DRAW_2474);
    expect((await send()).status).toBe(400);
    expect(api.push.sent).toEqual([]);
  });

  it('is sent by a later run after the push failed or no phone was there, with the numbers it had first', async () => {
    api.push.failing = true;
    expect(await (await send()).json()).toEqual({ sent: 0, alreadySent: false });
    api.push.failing = false;
    await api.call('/v1/me', { method: 'PATCH', token: friend, json: { notify: false } });
    expect(await (await send()).json()).toEqual({ sent: 0, alreadySent: false });
    await api.call('/v1/me', { method: 'PATCH', token: friend, json: { notify: true } });
    expect(await (await send({ ...PICK, main: [1, 2, 3, 4, 5, 6], outlook: USUAL })).json()).toEqual({ sent: 1, alreadySent: false });
    expect(api.push.sent.at(-1)?.body).toContain('4 13 20 22 33 41\nسحب عادي');
  });

  it("drops an uninstalled app's push token", async () => {
    api.push.gone.add(PHONE);
    await send();
    const row = await d1.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE push_token = ?').bind(PHONE).first<{ n: number }>();
    expect(row?.n).toBe(0);
  });

  it('lets only our own GitHub workflow in: no other one, no admin, nobody else', async () => {
    const other = await api.github.token({ workflow_ref: PICK_WORKFLOW.replace('main', 'test') });
    for (const token of [other, ADMIN_TOKEN, friend, '']) expect((await send(PICK, token)).status).toBe(401);
    expect(api.push.sent).toEqual([]);
  });

  it('refuses impossible numbers', async () => {
    for (const bad of [
      { ...PICK, main: [4, 12, 14, 20, 22] },
      { ...PICK, main: [4, 4, 12, 14, 20, 22] },
      { ...PICK, main: [0, 4, 12, 14, 20, 22] },
      { ...PICK, main: [4, 12, 14, 20, 22, 43] },
      { ...PICK, outlook: { ...USUAL, level: 'great' } },
      { ...PICK, priceLbp: 0 },
      null,
    ]) {
      expect((await send(bad)).status).toBe(400);
    }
    expect(api.push.sent).toEqual([]);
  });
});

describe('GET /v1/pick', () => {
  it('shows the next numbers to the accounts that get the push, and to no other customer', async () => {
    await hold({ ...DRAW_2473, drawDate: beirutDay(new Date()) }); // so the next one is still to come
    await send();
    const { token: admin } = await api.signIn({ sub: '200', email: ADMIN_EMAIL });
    const { token: customer } = await api.signIn();
    const shown = { drawTitle: 'سحب 2474', drawDay: expect.stringMatching(/^(الاثنين|الخميس) \d+\/\d+$/), main: [4, 13, 20, 22, 33, 41], note: NOTE };
    expect([await homePick(friend), await homePick(admin), await homePick(customer)]).toEqual([shown, shown, null]);
    expect((await api.call('/v1/pick')).status).toBe(401);
  });

  it('shows them from the morning they come until the draw, then waits for the next ones', async () => {
    const c = services();
    const user = (await c.resolve('userRepository').findByEmail(FRIEND)) as User;
    const at = async (time: string) => {
      const pick = await c.resolve('pickService').forUser(user, new Date(time));
      return pick && `${pick.drawTitle}، ${pick.drawDay}`;
    };
    expect(await at('2026-12-07T18:00:00Z')).toBeNull();
    await hold(DRAW_2473); // on Monday 7 December
    expect(await at('2026-12-08T07:00:00Z')).toBeNull();
    await send();
    expect(await at('2026-12-10T17:29:00Z')).toBe('سحب 2474، الخميس 10/12');
    expect(await at('2026-12-10T17:30:00Z')).toBeNull(); // 7:30 PM in Beirut
    await hold(DRAW_2474);
    expect(await at('2026-12-11T07:00:00Z')).toBeNull();
    await send({ ...PICK, drawNumber: 2475 });
    expect(await at('2026-12-11T08:10:00Z')).toBe('سحب 2475، الاثنين 14/12');
  });
});

describe('GET /v1/admin/picks', () => {
  const report = async () => {
    const { token } = await api.signIn({ sub: '200', email: ADMIN_EMAIL });
    return (await (await api.call('/v1/admin/picks', { token })).json()) as PicksDto;
  };

  it('is for admins only, and starts empty', async () => {
    expect((await api.call('/v1/admin/picks', { token: friend })).status).toBe(403);
    expect(await report()).toEqual({ next: null, past: [], total: null });
  });

  it("shows the next draw's numbers, how good the draw is, and who got them", async () => {
    await hold(DRAW_2473);
    await send({ ...PICK, outlook: USUAL });
    expect(await report()).toEqual({
      next: {
        drawNumber: 2474,
        day: 'الخميس 10/12',
        pick: { main: [4, 13, 20, 22, 33, 41], outlook: USUAL, sentAt: expect.any(String), phones: 1, sentTo: [FRIEND] },
        lateUrl: null,
      },
      past: [],
      total: null,
    });
  });

  it('shows them too when no phone got them, or the jackpot is not announced', async () => {
    await hold(DRAW_2473);
    api.push.failing = true;
    await send();
    expect((await report()).next?.pick).toEqual({ main: [4, 13, 20, 22, 33, 41], outlook: null, sentAt: null, phones: 0, sentTo: [] });
  });

  it('shows how the earlier ones did, and what playing them all would have cost and won', async () => {
    await send({ ...PICK, drawNumber: 2472, outlook: USUAL });
    await send({ ...PICK, drawNumber: 2473, main: [4, 11, 20, 1, 2, 3], outlook: { ...USUAL, level: 'good' } });
    await send({ ...PICK, main: [1, 6, 7, 13, 2, 3] });
    await hold({ ...DRAW_2473, drawNumber: 2472, drawDate: '2026-12-03', numbers: { ...DRAW_2473.numbers, main: [1, 2, 3, 5, 6, 7] } });
    await hold(DRAW_2473); // 4 11 20 21 22 30
    await hold(DRAW_2474); // 1 6 7 13 37 41
    expect(await report()).toMatchObject({
      next: { drawNumber: 2475, day: 'الاثنين 14/12', pick: null },
      past: [
        { drawNumber: 2474, main: [1, 2, 3, 6, 7, 13], level: null, matched: 4, result: '2,678,200 ل.ل.' },
        { drawNumber: 2473, level: 'good', matched: 3, result: '400,000 ل.ل.' },
        { drawNumber: 2472, level: 'usual', matched: 0, result: 'ما ربحت' },
      ],
      total: { draws: 3, paid: '300,000 ل.ل.', won: '3,078,200 ل.ل.' },
    });
  });

  it('counts confirmed results only, and never invents an amount', async () => {
    await send({ ...PICK, drawNumber: 2473, main: [4, 11, 20, 21, 22, 30] }); // all 6 right, and nobody else had them
    await send({ ...PICK, main: [1, 6, 7, 2, 3, 4] });
    await hold(DRAW_2473);
    await hold(DRAW_2474, 'single_source');
    expect(await report()).toMatchObject({
      past: [
        { drawNumber: 2474, matched: 3, result: 'شكلك ربحت — غير مؤكد' },
        { drawNumber: 2473, matched: 6, result: 'المبلغ بيتأكّد بنقطة البيع' },
      ],
      total: { draws: 1, paid: '100,000 ل.ل.', won: 'المبلغ بيتأكّد بنقطة البيع' },
    });
  });

  it('says when the numbers are late, from 12:30 on the day after a draw, and where to see why', async () => {
    const url = 'https://github.com/owner/loto/actions/workflows/suggestion.yml';
    await send();
    await hold(DRAW_2474); // on 10 December: the numbers here are now the last draw's
    const picks = services().resolve('pickService');
    expect(await picks.late(new Date('2026-12-11T10:29:00Z'))).toBeNull();
    expect(await picks.late(new Date('2026-12-11T10:30:00Z'))).toEqual({ drawNumber: 2475, url });
    expect((await report()).next).toMatchObject({ drawNumber: 2475, pick: null, lateUrl: url });
    const { token } = await api.signIn({ sub: '200', email: ADMIN_EMAIL });
    const problems = async () => ((await (await api.call('/v1/admin/problems', { token })).json()) as Record<string, unknown>).latePicks;
    expect(await problems()).toEqual([{ drawNumber: 2475, url }]);

    await send({ ...PICK, drawNumber: 2475 });
    expect(await problems()).toEqual([]);
    await hold({ ...DRAW_2474, drawNumber: 2475, drawDate: beirutDay(new Date()) }); // the next one comes tomorrow
    expect(await problems()).toEqual([]);
    expect((await report()).next).toMatchObject({ drawNumber: 2476, pick: null, lateUrl: null });
  });
});
