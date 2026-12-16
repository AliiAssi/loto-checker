import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { D1ProviderHealthRepository } from '../../src/infrastructure/repositories/d1/provider-health.repository';
import { buildTestContainer } from '../helpers/container';
import { createTestD1, type TestD1 } from '../helpers/d1';
import { realSitesToday } from '../helpers/fixtures';
import { fails, golden, reads } from '../helpers/vision';

let d1: TestD1;
beforeAll(async () => {
  d1 = await createTestD1();
});
afterAll(() => d1.dispose());
beforeEach(() => d1.reset());

const ADMIN_TOKEN = 'test-admin-token-0123456789';
const app = createApp({
  makeContainer: (env) => {
    const container = buildTestContainer({ db: d1.db, http: realSitesToday(), env });
    container.singleton('visionProviders', () => [
      fails('groq', 'a', 'rate_limited'),
      reads('gemini', 'b', golden()),
      reads('openrouter', 'c', golden()),
    ]);
    return container;
  },
});

const post = (body: unknown, env: Record<string, string> = {}) =>
  app.request(
    '/admin/vision/read',
    { method: 'POST', headers: { Authorization: `Bearer ${ADMIN_TOKEN}` }, body: JSON.stringify(body) },
    { ADMIN_TOKEN, ...env },
  );

describe('POST /admin/vision/read', () => {
  it('runs the whole pipeline and records the failing model in D1', async () => {
    const res = await post({ imageBase64: `data:image/jpeg;base64,${'A'.repeat(200)}` });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      kind: 'reading',
      agreed: true,
      reading: { drawNumber: 2475, lines: [[7, 13, 21, 26, 33, 40]], zeed: '36679' },
      attempts: [
        { slotId: 'groq:a', outcome: 'failed', failure: 'rate_limited' },
        { slotId: 'gemini:b', outcome: 'read' },
        { slotId: 'openrouter:c', outcome: 'read' },
      ],
    });
    const health = await new D1ProviderHealthRepository(d1.db).all();
    expect(health.get('groq:a')).toMatchObject({ consecutiveFailures: 1 });
    expect(health.get('groq:a')?.cooldownUntil).not.toBeNull();
    expect(health.get('gemini:b')).toMatchObject({ consecutiveFailures: 0 });
  });

  it('refuses a missing or oversized image', async () => {
    expect((await post({})).status).toBe(400);
    const tooBig = await post({ imageBase64: 'A'.repeat(500) }, { VISION_MAX_IMAGE_BASE64_CHARS: '300' });
    expect(tooBig.status).toBe(400);
    expect(await tooBig.json()).toMatchObject({ error: { message: 'image too large (max 300 base64 characters)' } });
  });
});
