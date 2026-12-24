import { describe, expect, it, vi } from 'vitest';
import { pushMessageAr, withdrawnPushAr } from '../../src/domain/display-ar';
import type { Ticket } from '../../src/infrastructure/models/ticket.model';
import {
  WINNING_LINE,
  at,
  numbered,
  pushTokenOf,
  saveDraw,
  setUpRuns,
  ticketIdOf,
  whileChecking,
} from '../helpers/waiting-tickets';

const DRAW = 2474; // the saved pages of both sites have it
const won = pushMessageAr('won', DRAW);
const notWon = pushMessageAr('not_won', DRAW);
/** Seeded tickets: every 10th wins. */
const oncePerCustomer = (count: number) => numbered(count, (i) => [i % 10 === 0 ? won : notWon]);

const t = setUpRuns();

describe('more than 100 tickets waiting for one draw', () => {
  it('all get their result and one push, in one run', async () => {
    await t.seed({ count: 200, from: DRAW });
    const { container, polling } = t.newRun();
    await polling.backfill(DRAW, DRAW, at(0));

    expect(t.pushes(200)).toEqual(oncePerCustomer(200));
    expect(await t.ticketsWaiting()).toBe(0);
    const results = await container.resolve('ticketResultRepository').forTickets(numbered(200, ticketIdOf));
    expect(numbered(200, (i) => results.get(ticketIdOf(i)))).toMatchObject(
      numbered(200, (i) => {
        const verdict = i % 10 === 0 ? 'won' : 'not_won';
        return [{ drawNumber: DRAW, verdict, totalLbp: verdict === 'won' ? 400_000 : 0, notifiedVerdict: verdict }];
      }),
    );
    expect(await t.countOf("activity WHERE type = 'result'")).toBe(200);
    expect(await t.countOf("activity WHERE type = 'notified'")).toBe(200);
  });

  it('more than one run may do: it stops at its limit, and the next run does the rest', async () => {
    await t.seed({ count: 201, from: DRAW });
    const first = t.newRun();
    const pushRequests = vi.spyOn(t.push, 'send');
    await first.polling.backfill(DRAW, DRAW, at(0));
    expect(t.push.sent).toHaveLength(200);
    expect(first.meter.queries).toBeLessThan(100); // D1 allows 1,000
    expect(pushRequests).toHaveBeenCalledTimes(4); // a full backfill fetches 42 pages; 50 requests are allowed in all

    await t.newRun().polling.poll(at(10));
    await t.newRun().polling.poll(at(20)); // nothing left
    expect(t.pushes(201)).toEqual(oncePerCustomer(201));
    expect(await t.ticketsWaiting()).toBe(0);
  });

  it('single source, then confirmed: winners hear twice, the others only once it is sure', async () => {
    await t.seed({ count: 120, from: DRAW });
    const { container } = t.newRun();
    const handler = container.resolve('drawPublishedHandler');
    // A run's time is when it was due: the one that confirms the draw can be a little "older" than these results.
    await handler.onDrawPublished(await saveDraw(container, DRAW, 'single_source', at(0)), null, at(61));
    expect(t.push.sent).toHaveLength(12);
    expect(await t.ticketsWaiting()).toBe(120);

    await handler.onDrawPublished(await saveDraw(container, DRAW, 'confirmed', at(60)), 'single_source', at(60));
    const winnerHears = [pushMessageAr('won_unconfirmed', DRAW), won];
    expect(t.pushes(120)).toEqual(numbered(120, (i) => (i % 10 === 0 ? winnerHears : [notWon])));
    expect(await t.ticketsWaiting()).toBe(0);
  });

  it('a withdrawn draw: everyone who was told they won hears that it is being checked again', async () => {
    await t.seed({ count: 150, from: DRAW, line: () => WINNING_LINE });
    const { container, meter } = t.newRun();
    const handler = container.resolve('drawPublishedHandler');
    await handler.onDrawPublished(await saveDraw(container, DRAW, 'single_source', at(0)), null, at(0));

    meter.queries = 0;
    await container.resolve('drawRepository').delete(DRAW);
    await handler.onDrawWithdrawn(DRAW, at(60));
    expect(meter.queries).toBeLessThan(10);
    const hears = [pushMessageAr('won_unconfirmed', DRAW), withdrawnPushAr(DRAW)];
    expect(t.pushes(150)).toEqual(numbered(150, () => hears));
    expect(await t.countOf('ticket_results')).toBe(0);
  });

  it('those that cannot be checked do not hold up the others', async () => {
    await t.seed({ count: 120, from: DRAW });
    await t.db.prepare('DELETE FROM ticket_lines WHERE ticket_id < ?').bind(ticketIdOf(60)).run(); // more than a batch
    const { logs, polling } = t.newRun();
    await polling.backfill(DRAW, DRAW, at(0));
    expect(t.pushes(120)).toEqual(oncePerCustomer(120).map((pushes, i) => (i < 60 ? [] : pushes)));
    expect(logs.find((line) => line.includes('checking a ticket failed'))).toContain(ticketIdOf(0));
  });
});

describe('nobody is told twice, or wrongly', () => {
  it('when two runs check the same tickets at the same time', async () => {
    await t.newRun().polling.backfill(DRAW, DRAW, at(0));
    await t.seed({ count: 150, from: DRAW, to: DRAW + 1 }); // they go on waiting, for the next draw
    await Promise.all([t.newRun().polling.poll(at(10)), t.newRun().polling.poll(at(10))]);
    expect(t.pushes(150)).toEqual(oncePerCustomer(150));
    expect(await t.countOf("activity WHERE type = 'result'")).toBe(150);
  });

  it('when a ticket still waits for its next draw', async () => {
    await t.seed({ count: 110, from: DRAW, to: DRAW + 1 });
    await t.newRun().polling.backfill(DRAW, DRAW, at(0));
    await t.newRun().polling.poll(at(10));
    expect(t.pushes(110)).toEqual(oncePerCustomer(110));
    expect(await t.ticketsWaiting()).toBe(110);
  });

  it('when a ticket is corrected or deleted while it is being checked', async () => {
    await t.newRun().polling.backfill(DRAW, DRAW, at(0));
    await t.seed({ count: 3, from: DRAW, line: () => WINNING_LINE });
    const { container, polling } = t.newRun();
    whileChecking(container, async () => {
      const tickets = container.resolve('ticketRepository');
      await tickets.delete(ticketIdOf(0));
      const ticket = (await tickets.get(ticketIdOf(1))) as Ticket;
      await tickets.update({ ...ticket, lines: [[2, 3, 4, 5, 8, 9]], updatedAt: at(9).toISOString() });
    });
    await polling.poll(at(10));
    expect(t.pushes(3)).toEqual([[], [], [won]]);
    expect(await t.countOf('ticket_results')).toBe(1);

    await t.newRun().polling.poll(at(20));
    expect(t.pushes(3)).toEqual([[], [notWon], [won]]);
  });

  it('when a single-source draw is stored again with other numbers', async () => {
    const [before, after] = [[1, 2, 3, 4, 5, 6], [11, 12, 13, 14, 15, 16]];
    const lines = [before, after, [1, 2, 3, 11, 12, 13]]; // the last one wins with both
    await t.seed({ count: 3, from: DRAW, line: (i) => lines[i] ?? [] });
    const { container } = t.newRun();
    const publish = async (main: number[], now: Date) =>
      container
        .resolve('drawPublishedHandler')
        .onDrawPublished(await saveDraw(container, DRAW, 'single_source', now, main), 'single_source', now);
    const maybeWon = pushMessageAr('won_unconfirmed', DRAW);

    await publish(before, at(0));
    expect(t.pushes(3)).toEqual([[maybeWon], [], [maybeWon]]);
    await publish(after, at(10));
    expect(t.pushes(3)).toEqual([[maybeWon], [maybeWon], [maybeWon]]);
    const results = await container.resolve('ticketResultRepository').forTickets(numbered(3, ticketIdOf));
    expect(numbered(3, (i) => results.get(ticketIdOf(i))?.[0]?.verdict)).toEqual([
      'unconfirmed',
      'won_unconfirmed',
      'won_unconfirmed',
    ]);
  });

  it('when the draw is replaced while its tickets are being checked', async () => {
    await t.seed({ count: 3, from: DRAW, line: () => WINNING_LINE });
    const { container } = t.newRun();
    const draw = await saveDraw(container, DRAW, 'single_source', at(0));
    whileChecking(container, () => saveDraw(container, DRAW, 'single_source', at(1), [2, 3, 4, 5, 8, 9]));
    await container.resolve('drawPublishedHandler').onDrawPublished(draw, null, at(0));
    expect(t.push.sent).toEqual([]); // they didn't win after all
    expect(await t.countOf('ticket_results')).toBe(0);
  });

  it('when their phone refuses the push: logged, not marked as told, not tried again', async () => {
    await t.seed({ count: 120, from: DRAW });
    for (let i = 0; i < 110; i++) t.push.gone.add(pushTokenOf(i));
    await t.newRun().polling.backfill(DRAW, DRAW, at(0));
    await t.newRun().polling.poll(at(10));
    expect(t.push.sent).toHaveLength(120);
    expect(await t.ticketsWaiting()).toBe(0);
    expect(await t.countOf("activity WHERE type = 'notify_failed'")).toBe(110);
    expect(await t.countOf('ticket_results WHERE notified_verdict IS NULL AND notified_at IS NULL')).toBe(110);
    expect(await t.countOf('sessions WHERE push_token IS NOT NULL')).toBe(10);
  });
});
