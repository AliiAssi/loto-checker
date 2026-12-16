import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { D1DrawRepository } from '../../src/infrastructure/repositories/d1/draw.repository';
import { type ApiHarness, SCAN_BODY, createApiHarness } from '../helpers/api';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { DRAW_2474 } from '../helpers/draws';
import { fails, golden, reads } from '../helpers/vision';

let d1: TestD1;
let api: ApiHarness;
let token: string;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(async () => {
  await d1.reset();
  api = await createApiHarness(d1);
  ({ token } = await api.signIn());
});

const json = async (res: Response) => (await res.json()) as Record<string, any>;
const scan = (as = token) => api.call('/v1/scan', { method: 'POST', token: as, body: SCAN_BODY });

async function storeDraw2474() {
  await new D1DrawRepository(d1.db).save({
    result: DRAW_2474,
    status: 'confirmed',
    zeedWinners: 3,
    sources: [],
    firstSeenAt: '2026-12-10T18:00:00Z',
    fetchedAt: '2026-12-10T18:00:00Z',
    confirmedAt: '2026-12-10T18:00:00Z',
  });
}

describe('POST /v1/scan', () => {
  it('before the draw: a verified ticket waiting for draw 2475, with the "we\'ll notify you" banner', async () => {
    const res = await scan();
    expect(res.status).toBe(201);
    const { kind, ticket } = await json(res);
    expect(kind).toBe('ticket');
    expect(ticket).toMatchObject({
      status: 'waiting_draw',
      statusLabel: 'ناطر السحب',
      verified: true,
      drawFrom: 2475,
      drawTo: 2475,
      lines: [[7, 13, 21, 26, 33, 40]],
      zeed: '36679',
      salesPoint: 2500,
      uncertainFields: [],
      outcome: null,
    });
    expect(ticket).toMatchObject({
      drawTitle: 'سحب 2475',
      drawDay: 'الاثنين 14/12',
      headline: { verdict: 'waiting', title: 'الورقة محفوظة', details: ['السحب يوم الاثنين 14/12', 'الساعة 7:30 المسا'], amount: null },
    });
    expect(ticket.draws).toHaveLength(1);
    expect(ticket.draws[0]).toMatchObject({ drawNumber: 2475, verdict: 'waiting' });
    expect(ticket.draws[0].display.banner).toContain('منبعتلك خبر لما تطلع النتيجة');
  });

  it('after the draw: the result right away, with amounts and the claim deadline', async () => {
    await storeDraw2474();
    api.vision = [
      reads('groq', 'a', golden({ draw_number: 2474, draw_date: '2026-12-10', sale_date: '2026-12-10', lines: [[41, 37, 13, 7, 6, 2]], zeed: '49225' })),
      reads('gemini', 'b', golden({ draw_number: 2474, draw_date: '2026-12-10', sale_date: '2026-12-10', lines: [[41, 37, 13, 7, 6, 2]], zeed: '49225' })),
    ];
    const { ticket } = await json(await scan());
    expect(ticket).toMatchObject({
      status: 'checked',
      outcome: { drawNumber: 2474, verdict: 'won', label: 'ربحت', total: '687,504,507 ل.ل.' },
    });
    expect(ticket.headline).toMatchObject({ verdict: 'won', label: 'ربحت 687,504,507 ل.ل.', amount: '687,504,507 ل.ل.', details: [] });
    const { display } = ticket.draws[0];
    expect(display.banner).toBe('مبروك! ربحت');
    expect(display.lines[0].prizes).toEqual([{ tier: 'T3', label: '5 أرقام', count: 1, amount: '154,171,174 ل.ل.' }]);
    expect(display.zeed).toBe('زيد: كل الأرقام الخمسة ✓');
    expect(display.claimDeadline).toBe('آخر مهلة لقبض الجائزة تقريباً 10/4/2027 (غير مؤكد)');
  });

  it('when the models disagree, the ticket waits on the confirm screen with the field highlighted', async () => {
    api.vision = [reads('groq', 'a', golden()), reads('gemini', 'b', golden({ zeed: '36670' }))];
    const { ticket } = await json(await scan());
    expect(ticket).toMatchObject({ status: 'needs_confirm', verified: false, uncertainFields: ['zeed'] });
    expect(ticket.draws[0]).toMatchObject({ verdict: 'needs_confirm' });
  });

  it('an unusable photo: retake advice in Arabic, no ticket', async () => {
    const blurry = golden({ legible: false });
    api.vision = [reads('groq', 'a', blurry), reads('gemini', 'b', blurry)];
    const res = await scan();
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ kind: 'retake', reason: 'illegible', message: 'ما قدرنا نقرا الأرقام منيح. جرّب تصوّر مرة تانية.' });
    expect((await json(await api.call('/v1/tickets', { token }))).tickets).toEqual([]);
  });

  it('no AI model answering is a 503 that does not count against the customer', async () => {
    api.vision = [fails('groq', 'a', 'timeout'), fails('gemini', 'b', 'server_error')];
    const res = await scan();
    expect(res.status).toBe(503);
    expect(await json(res)).toMatchObject({ error: { code: 'reading_unavailable', messageAr: 'ما قدرنا نقرا الورقة هلّق. جرّب كمان شوي.' } });
    expect((await json(await api.call('/v1/me', { token }))).scansToday).toBe(0);
  });

  it('enforces the daily limit per customer', async () => {
    api.env = { ...api.env, SCAN_LIMIT_PER_USER_PER_DAY: '2' };
    expect((await scan()).status).toBe(201);
    expect((await scan()).status).toBe(201);
    const third = await scan();
    expect(third.status).toBe(429);
    expect(await json(third)).toMatchObject({ error: { code: 'daily_limit', messageAr: 'وصلت للحد اليومي للفحص. جرّب بكرا.' } });
  });

  it('enforces the daily cap for everyone (protects the free AI quotas)', async () => {
    api.env = { ...api.env, GLOBAL_SCAN_CAP_PER_DAY: '1' };
    expect((await scan()).status).toBe(201);
    const other = await api.signIn({ sub: '300', email: 'other@example.com' });
    const res = await scan(other.token);
    expect(res.status).toBe(429);
    expect(await json(res)).toMatchObject({ error: { code: 'busy_today' } });
  });

  it('refuses a missing or oversized photo', async () => {
    expect((await api.call('/v1/scan', { method: 'POST', token, json: {} })).status).toBe(400);
    api.env = { ...api.env, VISION_MAX_IMAGE_BASE64_CHARS: '150' };
    expect((await scan()).status).toBe(400);
  });
});

describe('POST /v1/tickets/:id/confirm', () => {
  async function needsConfirm() {
    api.vision = [reads('groq', 'a', golden()), reads('gemini', 'b', golden({ zeed: '36670' }))];
    return (await json(await scan())).ticket as { id: string };
  }

  it('the customer\'s numbers make the ticket verified, and it waits for its draw', async () => {
    const { id } = await needsConfirm();
    const res = await api.call(`/v1/tickets/${id}/confirm`, {
      method: 'POST',
      token,
      json: { drawNumber: 2475, lines: [[40, 33, 26, 21, 13, 7]], zeed: '36679' },
    });
    expect(res.status).toBe(200);
    expect((await json(res)).ticket).toMatchObject({
      status: 'waiting_draw',
      verified: true,
      uncertainFields: [],
      lines: [[7, 13, 21, 26, 33, 40]],
      zeed: '36679',
    });
  });

  it('confirming a ticket whose draw is out shows the result at once', async () => {
    await storeDraw2474();
    const { id } = await needsConfirm();
    const res = await api.call(`/v1/tickets/${id}/confirm`, {
      method: 'POST',
      token,
      json: { drawNumber: 2474, lines: [[1, 2, 3, 4, 5, 6]], zeed: '11225', drawDate: '2026-12-10' },
    });
    const { ticket } = await json(res);
    expect(ticket).toMatchObject({ status: 'checked', outcome: { verdict: 'won' } }); // Zeed: last 3 digits
    expect(ticket.draws[0].display.zeed).toBe('زيد: آخر 3 أرقام ✓');
  });

  it('refuses impossible numbers, listing what is wrong', async () => {
    const { id } = await needsConfirm();
    const res = await api.call(`/v1/tickets/${id}/confirm`, {
      method: 'POST',
      token,
      json: { drawNumber: 2475, lines: [[7, 13, 21, 26, 33, 43]], zeed: '3667' },
    });
    expect(res.status).toBe(422);
    const { error } = await json(res);
    expect(error.code).toBe('invalid_numbers');
    expect(error.details.map((d: { field: string; code: string }) => `${d.field}:${d.code}`)).toEqual([
      'lines[0][5]:out_of_range',
      'zeed:zeed_format',
    ]);
  });
});

describe('history and privacy', () => {
  it('lists the customer\'s own tickets, newest first, and shows the detail', async () => {
    const first = (await json(await scan())).ticket;
    const second = (await json(await scan())).ticket;
    const { tickets } = await json(await api.call('/v1/tickets', { token }));
    expect(tickets.map((t: { id: string }) => t.id)).toEqual([second.id, first.id]);
    expect((await json(await api.call(`/v1/tickets/${first.id}`, { token }))).ticket.id).toBe(first.id);
  });

  it('another customer can neither see nor touch them', async () => {
    const mine = (await json(await scan())).ticket;
    const other = await api.signIn({ sub: '300', email: 'other@example.com' });
    expect((await api.call(`/v1/tickets/${mine.id}`, { token: other.token })).status).toBe(404);
    expect((await api.call(`/v1/tickets/${mine.id}`, { method: 'DELETE', token: other.token })).status).toBe(404);
    expect((await json(await api.call('/v1/tickets', { token: other.token }))).tickets).toEqual([]);
  });

  it('a customer can delete a ticket from their history', async () => {
    const mine = (await json(await scan())).ticket;
    expect((await api.call(`/v1/tickets/${mine.id}`, { method: 'DELETE', token })).status).toBe(200);
    expect((await api.call(`/v1/tickets/${mine.id}`, { token })).status).toBe(404);
  });
});
