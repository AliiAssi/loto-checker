import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { IResultsPollingService } from '../../../src/application/services_interfaces/results-polling.service.interface';
import { Container } from '../../../src/core/container';
import { CRONS } from '../../../src/core/crons';
import { createLogger } from '../../../src/core/logging';
import type { Registry } from '../../../src/core/registry';
import { safeEqual } from '../../../src/middleware/admin-token.middleware';
import { handleScheduled } from '../../../src/presentation/scheduled/results.cron';

function fakeContainer(calls: string[], logs: string[]) {
  const polling: IResultsPollingService = {
    poll: async (now) => {
      calls.push(`poll@${now.toISOString()}`);
      return { checkedAt: now.toISOString(), targets: [], outcomes: [] };
    },
    maintain: async (now) => {
      calls.push(`maintain@${now.toISOString()}`);
      return { checkedAt: now.toISOString(), calendarEntries: 0, backfilled: [], prunedChecks: 0 };
    },
    backfill: async () => [],
    refreshCalendar: async () => 0,
  };
  return new Container<Registry>()
    .singleton('logger', () => createLogger('test', (line) => logs.push(line)))
    .singleton('resultsPollingService', () => polling);
}

describe('cron triggers', () => {
  it('wrangler.toml lists exactly the crons the code handles', () => {
    const toml = readFileSync(new URL('../../../wrangler.toml', import.meta.url), 'utf8');
    const listed = JSON.parse(/^crons = (\[.*\])$/m.exec(toml)?.[1] ?? '[]');
    expect(listed).toEqual(Object.values(CRONS));
  });

  it.each([
    [CRONS.EVENING_POLL, 'poll'],
    [CRONS.MORNING_CATCH_UP, 'poll'],
    [CRONS.NIGHTLY_MAINTENANCE, 'maintain'],
  ])('%s runs %s at the scheduled time', async (cron, job) => {
    const calls: string[] = [];
    const scheduledTime = Date.parse('2026-12-14T17:40:00Z');
    await handleScheduled({ cron, scheduledTime }, {}, () => fakeContainer(calls, []));
    expect(calls).toEqual([`${job}@2026-12-14T17:40:00.000Z`]);
  });

  it('an unknown cron does nothing but log a warning', async () => {
    const calls: string[] = [];
    const logs: string[] = [];
    await handleScheduled({ cron: '* * * * *', scheduledTime: 0 }, {}, () => fakeContainer(calls, logs));
    expect(calls).toEqual([]);
    expect(logs.join()).toContain('unknown cron trigger');
  });
});

describe('safeEqual', () => {
  it('compares strings exactly', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', 'a')).toBe(false);
  });
});
