import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { StoredDraw } from '../../src/infrastructure/models/draw.model';
import {
  D1DrawCalendarRepository,
  D1DrawCheckRepository,
  D1DrawRepository,
} from '../../src/infrastructure/repositories/d1/draw.repository';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { DRAW_2473, DRAW_2474 } from '../helpers/draws';

let d1: TestD1;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(() => d1.reset());

const stored = (result = DRAW_2474, status: StoredDraw['status'] = 'confirmed'): StoredDraw => ({
  result,
  status,
  zeedWinners: 3,
  sources: [{ source: 'lebanon-lotto', status: 'published' }],
  firstSeenAt: '2026-12-10T18:00:00.000Z',
  fetchedAt: '2026-12-10T18:10:00.000Z',
  confirmedAt: status === 'confirmed' ? '2026-12-10T18:10:00.000Z' : null,
});

describe('D1DrawRepository', () => {
  it('saves and reads back a draw exactly', async () => {
    const repo = new D1DrawRepository(d1.db);
    await repo.save(stored());
    expect(await repo.get(2474)).toEqual(stored());
    expect(await repo.get(2475)).toBeNull();
  });

  it('upserts, lists by status, finds the latest and ranges, and deletes', async () => {
    const repo = new D1DrawRepository(d1.db);
    await repo.save(stored(DRAW_2473, 'single_source'));
    await repo.save(stored(DRAW_2474, 'single_source'));
    await repo.save(stored(DRAW_2474, 'confirmed'));
    expect((await repo.latest())?.result.drawNumber).toBe(2474);
    expect((await repo.listByStatus('single_source', 5)).map((d) => d.result.drawNumber)).toEqual([2473]);
    expect(await repo.numbersBetween(2470, 2480)).toEqual([2473, 2474]);
    await repo.delete(2473);
    expect(await repo.numbersBetween(2470, 2480)).toEqual([2474]);
  });

  it('the database refuses an unknown status', async () => {
    const repo = new D1DrawRepository(d1.db);
    await expect(repo.save({ ...stored(), status: 'maybe' as never })).rejects.toThrow(/CHECK constraint/);
  });
});

describe('D1DrawCalendarRepository', () => {
  it('upserts entries and returns them in draw order', async () => {
    const repo = new D1DrawCalendarRepository(d1.db);
    await repo.upsertMany(
      [
        { number: 2474, date: '2026-12-10' },
        { number: 2473, date: '2026-12-07' },
      ],
      '2026-12-11T00:00:00Z',
    );
    await repo.upsertMany([{ number: 2474, date: '2026-12-10' }], '2026-12-12T00:00:00Z');
    expect(await repo.all()).toEqual([
      { number: 2473, date: '2026-12-07' },
      { number: 2474, date: '2026-12-10' },
    ]);
  });
});

describe('D1DrawCheckRepository', () => {
  it('records checks, filters by outcome, and prunes old ones', async () => {
    const repo = new D1DrawCheckRepository(d1.db);
    await repo.add({ drawNumber: 2474, checkedAt: '2026-08-01T00:00:00.000Z', outcome: 'unpublished' });
    await repo.add({ drawNumber: 2474, checkedAt: '2026-12-10T18:00:00.000Z', outcome: 'conflict', detail: { fields: ['main'] } });
    await repo.add({ drawNumber: 2475, checkedAt: '2026-12-14T18:00:00.000Z', outcome: 'unpublished' });

    const conflicts = await repo.recent(10, ['conflict']);
    expect(conflicts).toMatchObject([{ drawNumber: 2474, outcome: 'conflict', detail: { fields: ['main'] } }]);
    expect((await repo.recent(10)).map((c) => c.drawNumber)).toEqual([2475, 2474, 2474]);

    expect(await repo.prune('2026-09-01T00:00:00.000Z')).toBe(1);
    expect(await repo.recent(10)).toHaveLength(2);
  });
});
