import { describe, expect, it } from 'vitest';
import { createLogger, redact } from '../../../src/core/logging';

describe('logging', () => {
  it('never writes images, tokens or keys', () => {
    expect(
      redact({
        imageBase64: 'AAAA',
        authorization: 'Bearer x',
        nested: { push_token: 'ExponentPushToken[x]', apiKey: 'k', drawNumber: 2475 },
        list: [{ sessionToken: 't' }],
      }),
    ).toEqual({
      imageBase64: '[redacted]',
      authorization: '[redacted]',
      nested: { push_token: '[redacted]', apiKey: '[redacted]', drawNumber: 2475 },
      list: [{ sessionToken: '[redacted]' }],
    });
  });

  it('writes one JSON line per event, with the scope', () => {
    const lines: string[] = [];
    const logger = createLogger('api', (line) => lines.push(line)).child('scan');
    logger.warn('provider slow', { provider: 'gemini', image: 'xyz' });
    expect(JSON.parse(lines[0] as string)).toEqual({
      level: 'warn',
      scope: 'api.scan',
      message: 'provider slow',
      provider: 'gemini',
      image: '[redacted]',
    });
  });
});
