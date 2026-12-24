import { afterAll, beforeAll, beforeEach, vi } from 'vitest';
import type { Bindings } from '../../src/core/env';
import type { AppContainer } from '../../src/core/registry';
import type { StoredDraw, StoredDrawStatus } from '../../src/infrastructure/models/draw.model';
import { FakePushSender, buildTestContainer } from './container';
import { createTestD1, type TestD1 } from './d1';
import { DRAW_2474 } from './draws';
import { realSitesToday } from './fixtures';
import { MeteredD1 } from './metered-d1';

/** 3 numbers of draw 2474 (01 06 07 13 37 41, bonus 31): a win. */
export const WINNING_LINE = [1, 6, 7, 20, 21, 22];
/** 1 number of draw 2474: no win. */
export const LOSING_LINE = [1, 20, 21, 22, 23, 24];

export const numbered = <T>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));

export const ticketIdOf = (i: number) => `ticket-${String(i).padStart(4, '0')}`;
export const pushTokenOf = (i: number) => `ExponentPushToken[phone-${i}]`;

export interface WaitingTicketsOptions {
  count: number;
  from: number;
  to?: number;
  /** Default: every 10th ticket wins in draw 2474. */
  line?: (i: number) => number[];
}

/**
 * Customers with one phone and one verified ticket each, all waiting for the same draws.
 * Written straight to the tables, each from one JSON value: binding row by row is slow here.
 */
async function seedWaitingTickets(db: D1Database, options: WaitingTicketsOptions): Promise<void> {
  const { count, from, to = from, line = (i) => (i % 10 === 0 ? WINNING_LINE : LOSING_LINE) } = options;
  const seeded = "'2026-12-10T10:00:00.000Z'"; // the same for all, so nothing can rely on it being unique
  const rows = JSON.stringify(
    numbered(count, (i) => ({ user: `user-${i}`, phone: pushTokenOf(i), ticket: ticketIdOf(i), line: line(i) })),
  );
  const insert = (into: string, select: string) =>
    db.prepare(`INSERT INTO ${into} SELECT ${select} FROM json_each(?)`).bind(rows);
  await db.batch([
    insert('users (id, email, name, created_at)', `value ->> 'user', value ->> 'user' || '@example.com', value ->> 'user', ${seeded}`),
    insert(
      'sessions (token_hash, user_id, platform, push_token, created_at, last_used_at)',
      `value ->> 'user', value ->> 'user', 'android', value ->> 'phone', ${seeded}, ${seeded}`,
    ),
    insert(
      'tickets (id, user_id, status, verified, draw_from, draw_to, created_at, updated_at)',
      `value ->> 'ticket', value ->> 'user', 'waiting_draw', 1, ${from}, ${to}, ${seeded}, ${seeded}`,
    ),
    insert('ticket_lines (ticket_id, idx, numbers_json)', "value ->> 'ticket', 0, value ->> 'line'"),
  ]);
}

/** A time during and after the evening of draw 2474. */
export const at = (minutes: number) => new Date(Date.parse('2026-12-10T18:30:00Z') + minutes * 60_000);

export async function saveDraw(
  container: AppContainer,
  drawNumber: number,
  status: StoredDrawStatus,
  now: Date,
  main = DRAW_2474.numbers.main,
): Promise<StoredDraw> {
  const draw: StoredDraw = {
    result: { ...DRAW_2474, drawNumber, numbers: { ...DRAW_2474.numbers, main } },
    status,
    zeedWinners: 0,
    sources: [],
    firstSeenAt: now.toISOString(),
    fetchedAt: now.toISOString(),
    confirmedAt: status === 'confirmed' ? now.toISOString() : null,
  };
  await container.resolve('drawRepository').save(draw);
  return draw;
}

/** Something else happens after the run read its first tickets, and before it saves their results. */
export function whileChecking(container: AppContainer, happens: () => Promise<unknown>): void {
  const tickets = container.resolve('ticketRepository');
  const read = tickets.uncheckedForDraw.bind(tickets);
  tickets.uncheckedForDraw = async (...args) => {
    const batch = await read(...args);
    if (batch.length > 0) {
      tickets.uncheckedForDraw = read;
      await happens();
    }
    return batch;
  };
}

/**
 * A database and customers' phones, reset for every test, and runs that share them.
 * The local database refuses more than 100 bound values per query, like D1 itself.
 */
export function setUpRuns() {
  vi.setConfig({ testTimeout: 30_000 }); // hundreds of tickets, on a machine that may be busy
  let d1: TestD1;
  let push = new FakePushSender();
  beforeAll(async () => {
    d1 = await createTestD1();
  });
  afterAll(() => d1.dispose());

  const reset = async () => {
    await d1.reset();
    // As on live, the calendar is known: a run doesn't have to read the draws index first.
    await d1.db.prepare("INSERT INTO draw_calendar VALUES (2474, '2026-12-10', '2026-12-10T02:30:00.000Z')").run();
    push = new FakePushSender();
  };
  beforeEach(reset);

  const countOf = async (from: string) =>
    (await d1.db.prepare(`SELECT COUNT(*) AS n FROM ${from}`).first<{ n: number }>())?.n ?? 0;
  return {
    reset,
    get db() {
      return d1.db;
    },
    get push() {
      return push;
    },
    /** One run on Cloudflare: its own container and its own query count. */
    newRun(env: Bindings = {}) {
      const meter = new MeteredD1(d1.db);
      const logs: string[] = [];
      const container = buildTestContainer({ db: meter.db, http: realSitesToday(), push, env, logs });
      return { meter, logs, container, polling: container.resolve('resultsPollingService') };
    },
    seed: (options: WaitingTicketsOptions) => seedWaitingTickets(d1.db, options),
    /** What each customer was sent, by number. */
    pushes: (customers: number) =>
      numbered(customers, (i) => push.sent.filter((m) => m.to === pushTokenOf(i)).map((m) => m.body)),
    countOf,
    ticketsWaiting: () => countOf("tickets WHERE status = 'waiting_draw'"),
  };
}
