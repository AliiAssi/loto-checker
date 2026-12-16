import { beforeEach, describe, expect, it } from 'vitest';
import {
  VisionConsensusService,
  orderForConsensus,
} from '../../../src/application/services/vision-consensus.service';
import { loadConfig } from '../../../src/core/config';
import { createLogger } from '../../../src/core/logging';
import type { IVisionProvider } from '../../../src/infrastructure/clients_interfaces/vision-provider.interface';
import type {
  IDrawCalendarRepository,
  IDrawRepository,
} from '../../../src/infrastructure/repositories_interfaces/draw.repository.interface';
import { CALENDAR_2026 } from '../../helpers/draws';
import { IMAGE, InMemoryProviderHealth, fails, golden, reads } from '../../helpers/vision';

const NOW = new Date('2026-12-14T12:30:00Z');
const calendarRepo = { all: async () => CALENDAR_2026, upsertMany: async () => {} } as IDrawCalendarRepository;
const drawRepo = { latest: async () => null } as unknown as IDrawRepository;

let health: InMemoryProviderHealth;
beforeEach(() => {
  health = new InMemoryProviderHealth();
});

function service(providers: IVisionProvider[], env: Record<string, string> = {}) {
  return new VisionConsensusService({
    providers,
    health,
    calendar: calendarRepo,
    draws: drawRepo,
    config: loadConfig(env),
    logger: createLogger('test', () => {}),
  });
}

describe('two models agree', () => {
  it('accepts the reading with nothing to confirm, without asking a third model', async () => {
    const third = reads('openrouter', 'c', golden());
    const result = await service([reads('groq', 'a', golden()), reads('gemini', 'b', golden()), third]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'reading', agreed: true, uncertainFields: [], readingsUsed: 2 });
    if (result.kind !== 'reading') return;
    expect(result.reading.lines).toEqual([[7, 13, 21, 26, 33, 40]]);
    expect(result.reading.zeed).toBe('36679');
    expect(third.calls).toBe(0);
  });

  it('asks two different providers first when it can (more independent)', () => {
    const chain = [reads('gemini', 'a', {}), reads('gemini', 'b', {}), reads('groq', 'c', {})];
    expect(orderForConsensus(chain).map((p) => p.slotId)).toEqual(['gemini:a', 'groq:c', 'gemini:b']);
  });
});

describe('fallback and cooldown', () => {
  it('a rate-limited model is replaced by the next one and put on cooldown', async () => {
    const limited = fails('groq', 'a', 'rate_limited', 1200); // Retry-After: 20 min
    const result = await service([limited, reads('gemini', 'b', golden()), reads('openrouter', 'c', golden())]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'reading', agreed: true, readingsUsed: 2 });
    expect(health.rows.get('groq:a')).toMatchObject({
      consecutiveFailures: 1,
      cooldownUntil: '2026-12-14T12:50:00.000Z', // Retry-After: 20 min
    });
  });

  it.each([
    [30, '2026-12-14T12:31:00.000Z'], // a per-minute limit: at least 1 minute
    [undefined, '2026-12-14T12:40:00.000Z'], // no Retry-After: the configured 10 minutes
  ])('rate-limit cooldown with Retry-After %s s', async (retryAfterSec, until) => {
    await service([fails('groq', 'a', 'rate_limited', retryAfterSec), reads('gemini', 'b', golden())]).read(IMAGE, NOW);
    expect(health.rows.get('groq:a')?.cooldownUntil).toBe(until);
  });

  it('skips a model that is still on cooldown', async () => {
    const cooling = reads('groq', 'a', golden());
    await health.recordFailure('groq:a', 'rate_limited', '2026-12-14T13:00:00.000Z', NOW.toISOString());
    const result = await service([cooling, reads('gemini', 'b', golden()), reads('openrouter', 'c', golden())]).read(IMAGE, NOW);
    expect(cooling.calls).toBe(0);
    expect(result.attempts[0]).toMatchObject({ slotId: 'groq:a', outcome: 'skipped_cooldown' });
    expect(result).toMatchObject({ kind: 'reading', agreed: true });
  });

  it('an unusable answer counts as a failure, but one odd answer causes no cooldown', async () => {
    const odd = reads('groq', 'a', { lines: [['forty']] });
    const result = await service([odd, reads('gemini', 'b', golden()), reads('openrouter', 'c', golden())]).read(IMAGE, NOW);
    expect(result.attempts.find((a) => a.slotId === 'groq:a')?.outcome).toBe('unusable_answer');
    expect(health.rows.get('groq:a')).toMatchObject({ consecutiveFailures: 1, cooldownUntil: null });
    expect(result).toMatchObject({ kind: 'reading', agreed: true });
  });

  it('a success clears the failure count', async () => {
    await health.recordFailure('groq:a', 'timeout', null, NOW.toISOString());
    await service([reads('groq', 'a', golden()), reads('gemini', 'b', golden())]).read(IMAGE, NOW);
    expect(health.rows.get('groq:a')?.consecutiveFailures).toBe(0);
  });

  it('when no model answers at all, the scan is "unavailable" (try again later)', async () => {
    const result = await service([fails('groq', 'a', 'timeout'), fails('gemini', 'b', 'server_error')]).read(IMAGE, NOW);
    expect(result.kind).toBe('unavailable');
    expect(result.attempts.map((a) => a.outcome)).toEqual(['failed', 'failed']);
  });
});

describe('disagreement', () => {
  const typo = golden({ lines: [[40, 33, 28, 21, 13, 7]] });

  it('asks a third model, and the majority decides', async () => {
    const third = reads('openrouter', 'c', golden());
    const result = await service([reads('groq', 'a', golden()), reads('gemini', 'b', typo), third]).read(IMAGE, NOW);
    expect(third.calls).toBe(1);
    expect(result).toMatchObject({ kind: 'reading', agreed: true, readingsUsed: 3 });
  });

  it('with no majority, the differing number is highlighted for the customer', async () => {
    const result = await service([
      reads('groq', 'a', golden()),
      reads('gemini', 'b', typo),
      reads('openrouter', 'c', golden({ lines: [[40, 33, 29, 21, 13, 7]] })),
    ]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'reading', agreed: false, uncertainFields: ['lines[0][3]'] });
  });

  it('with no third model available, the disagreement goes to the confirm screen', async () => {
    const result = await service([reads('groq', 'a', golden()), reads('gemini', 'b', golden({ zeed: '36670' }))]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'reading', agreed: false, uncertainFields: ['zeed'] });
  });
});

describe('only one model answered', () => {
  it('the customer checks the important numbers', async () => {
    const result = await service([reads('groq', 'a', golden()), fails('gemini', 'b', 'timeout')]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'reading', agreed: false, readingsUsed: 1 });
    if (result.kind === 'reading') expect(result.uncertainFields).toEqual(['lines', 'draw_number', 'zeed']);
  });
});

describe('not a usable photo', () => {
  it('both models say it is not a Loto ticket → retake', async () => {
    const notTicket = golden({ is_loto_ticket: false, lines: [] });
    const result = await service([reads('groq', 'a', notTicket), reads('gemini', 'b', notTicket)]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'retake', reason: 'not_a_ticket' });
  });

  it('both say it is unreadable → retake with tips', async () => {
    const blurry = golden({ legible: false });
    const result = await service([reads('groq', 'a', blurry), reads('gemini', 'b', blurry)]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'retake', reason: 'illegible' });
  });

  it('one says "not a ticket", one reads it: no retake, the readable answer is used and checked', async () => {
    const result = await service([
      reads('groq', 'a', golden({ is_loto_ticket: false, lines: [] })),
      reads('gemini', 'b', golden()),
    ]).read(IMAGE, NOW);
    expect(result.kind).toBe('reading');
    if (result.kind !== 'reading') return;
    expect(result.reading.lines).toEqual([[7, 13, 21, 26, 33, 40]]);
    expect(result.agreed).toBe(false);
  });
});

describe('the deterministic checks still apply when models agree', () => {
  it('draw number equal to the sales point (a swap) is highlighted', async () => {
    const swapped = golden({ sales_point: 2475 });
    const result = await service([reads('groq', 'a', swapped), reads('gemini', 'b', swapped)]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'reading', agreed: false });
    if (result.kind === 'reading') expect(result.uncertainFields).toEqual(['draw_number', 'sales_point']);
  });

  it('a ticket type with no real photo in the eval yet (two lines) always goes to the confirm screen', async () => {
    const twoLines = golden({ lines: [[40, 33, 26, 21, 13, 7], [12, 9, 5, 4, 2, 1]] });
    const result = await service([reads('groq', 'a', twoLines), reads('gemini', 'b', twoLines)]).read(IMAGE, NOW);
    expect(result).toMatchObject({ kind: 'reading', agreed: false, uncertainFields: ['ticket_type'] });

    const trusting = await service([reads('groq', 'a', twoLines), reads('gemini', 'b', twoLines)], {
      VISION_UNPROVEN_TYPES_NEED_CONFIRM: 'false',
    }).read(IMAGE, NOW);
    expect(trusting).toMatchObject({ kind: 'reading', agreed: true });
  });
});
