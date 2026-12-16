import { describe, expect, it } from 'vitest';
import { BROWSER_USER_AGENT, FetchHttpClient, HttpError } from '../../../src/infrastructure/clients/http-client';

describe('FetchHttpClient', () => {
  it('sends a desktop User-Agent (a mobile one gets redirected to a different page layout)', async () => {
    let sent: Headers | undefined;
    const client = new FetchHttpClient(1000, async (_url, init) => {
      sent = new Headers(init?.headers);
      return new Response('<html></html>');
    });
    expect(await client.getText('https://example.test/')).toEqual({ status: 200, body: '<html></html>' });
    expect(sent?.get('User-Agent')).toBe(BROWSER_USER_AGENT);
    expect(BROWSER_USER_AGENT).not.toMatch(/Mobile|Android|iPhone/);
  });

  it('turns non-2xx answers and network failures into HttpError', async () => {
    const notFound = new FetchHttpClient(1000, async () => new Response('nope', { status: 502 }));
    await expect(notFound.getText('https://example.test/')).rejects.toMatchObject({ status: 502 });
    const down = new FetchHttpClient(1000, async () => {
      throw new TypeError('connection refused');
    });
    await expect(down.getText('https://example.test/')).rejects.toBeInstanceOf(HttpError);
  });
});
