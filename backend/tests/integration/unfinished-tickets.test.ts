import { expect, it } from 'vitest';
import type { IResultsPollingService } from '../../src/application/services_interfaces/results-polling.service.interface';
import { pushMessageAr } from '../../src/domain/display-ar';
import { WINNING_LINE, at, numbered, saveDraw, setUpRuns } from '../helpers/waiting-tickets';

// Tickets that a run left without a result: too many for it, or it failed.

const DRAW = 2474; // the saved pages of both sites have it
/** Seeded tickets: every 10th wins. */
const oncePerCustomer = (count: number) =>
  numbered(count, (i) => [pushMessageAr(i % 10 === 0 ? 'won' : 'not_won', DRAW)]);

const t = setUpRuns();

it.each<[string, (polling: IResultsPollingService) => Promise<unknown>]>([
  ['the evening poll', (polling) => polling.poll(at(10))],
  ['the nightly maintenance', (polling) => polling.maintain(at(10))],
  ['a backfill of the same draw', (polling) => polling.backfill(DRAW, DRAW, at(10))],
])('%s checks them, though the draw is already confirmed', async (_name, nextRun) => {
  await t.newRun().polling.backfill(DRAW, DRAW, at(0));
  await t.seed({ count: 150, from: DRAW });
  await nextRun(t.newRun().polling);
  expect(t.pushes(150)).toEqual(oncePerCustomer(150));
  expect(await t.ticketsWaiting()).toBe(0);
});

it('a run that fails halfway: the next one checks the others, and tells nobody twice', async () => {
  await t.seed({ count: 250, from: DRAW });
  const failing = t.newRun();
  failing.meter.failWhen = () => t.push.sent.length >= 100;
  await expect(failing.polling.backfill(DRAW, DRAW, at(0))).rejects.toThrow('D1_ERROR');
  expect(t.push.sent).toHaveLength(100);
  expect(await t.ticketsWaiting()).toBe(150);

  await t.newRun().polling.poll(at(10));
  expect(t.pushes(250)).toEqual(oncePerCustomer(250));
  expect(await t.ticketsWaiting()).toBe(0);
});

it('whichever query a run fails at, everyone is told once in the end', async () => {
  const count = 60; // two batches
  await t.seed({ count, from: DRAW });
  const healthy = t.newRun();
  await healthy.polling.backfill(DRAW, DRAW, at(0));

  for (let failAt = 1; failAt <= healthy.meter.queries; failAt++) {
    await t.reset();
    await t.seed({ count, from: DRAW });
    const failing = t.newRun();
    failing.meter.failWhen = () => failing.meter.queries === failAt;
    await expect(failing.polling.backfill(DRAW, DRAW, at(0)), `query ${failAt}`).rejects.toThrow('D1_ERROR');
    await t.newRun().polling.poll(at(10));
    expect(t.pushes(count), `query ${failAt}`).toEqual(oncePerCustomer(count));
    expect(await t.ticketsWaiting(), `query ${failAt}`).toBe(0);
  }
});

it('a run cut off while sending: nobody knows if those pushes arrived, so they are not sent again', async () => {
  await t.seed({ count: 120, from: DRAW });
  const { push } = t;
  const send = push.send.bind(push);
  push.send = async (messages) => {
    if (push.sent.length > 0) throw new Error('cut off');
    return send(messages);
  };
  await expect(t.newRun().polling.backfill(DRAW, DRAW, at(0))).rejects.toThrow('cut off');

  push.send = send;
  await t.newRun().polling.poll(at(10));
  expect(t.pushes(120).map((pushes) => pushes.length)).toEqual(
    numbered(120, (i) => (i >= 50 && i < 100 ? 0 : 1)), // the second batch
  );
  expect(await t.ticketsWaiting()).toBe(0); // everyone sees the result in the app
});

it('a run that fails right after sending: those customers still count as told', async () => {
  await t.seed({ count: 3, from: DRAW, line: () => WINNING_LINE });
  const publish = async ({ container }: ReturnType<typeof t.newRun>, now: Date) =>
    container
      .resolve('drawPublishedHandler')
      .onDrawPublished(await saveDraw(container, DRAW, 'single_source', now), null, now);
  const failing = t.newRun();
  failing.meter.failWhen = () => t.push.sent.length > 0;
  await expect(publish(failing, at(0))).rejects.toThrow('D1_ERROR');
  expect(t.push.sent).toHaveLength(3);

  await publish(t.newRun(), at(10)); // stored again, so checked again: they still win
  expect(t.push.sent).toHaveLength(3);
});

it('the limit covers all the draws of a run; the newest go first', async () => {
  const draws = [2471, 2472, 2473];
  const { container } = t.newRun();
  for (const drawNumber of draws) await saveDraw(container, drawNumber, 'confirmed', at(0));
  await t.seed({ count: 10, from: 2471, to: 2473 });
  const toldAbout = () => draws.map((n) => t.push.sent.filter((m) => m.data?.drawNumber === n).length);

  const twoBatches = { MATCH_MAX_TICKETS_PER_RUN: '100' };
  await t.newRun(twoBatches).polling.poll(at(10));
  expect(toldAbout()).toEqual([0, 10, 10]);
  expect(await t.ticketsWaiting()).toBe(10);
  await t.newRun(twoBatches).polling.poll(at(20));
  expect(toldAbout()).toEqual([10, 10, 10]);
  expect(await t.ticketsWaiting()).toBe(0);
});

it('a limit below one batch is kept, too', async () => {
  await t.seed({ count: 40, from: DRAW });
  const env = { MATCH_MAX_TICKETS_PER_RUN: '30' };
  await t.newRun(env).polling.backfill(DRAW, DRAW, at(0));
  expect(t.push.sent).toHaveLength(30);
  await t.newRun(env).polling.poll(at(10));
  expect(t.pushes(40)).toEqual(oncePerCustomer(40));
});
