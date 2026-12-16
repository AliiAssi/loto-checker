import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';

const app = createApp();

describe('HTTP app', () => {
  afterEach(() => vi.restoreAllMocks());

  it('GET /health reports the version from the Worker vars', async () => {
    const res = await app.request('/health', undefined, { APP_VERSION: '0.1.0' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, service: 'ticket-checker-api', version: '0.1.0' });
  });

  it('a bad setting gives a clear config error without leaking details', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await app.request('/health', undefined, { SYSTEM_PAYOUT: 'sometimes' });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: 'config_error', message: 'Server configuration is invalid' } });
    expect(logged).toHaveBeenCalledOnce();
  });

  it('unknown routes return JSON 404', async () => {
    const res = await app.request('/nope', undefined, {});
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: 'Not found' } });
  });
});
