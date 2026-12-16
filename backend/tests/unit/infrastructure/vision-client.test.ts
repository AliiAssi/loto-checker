import { describe, expect, it } from 'vitest';
import {
  OpenAICompatibleVisionClient,
  extractJsonObject,
} from '../../../src/infrastructure/clients/vision/openai-compatible.client';
import { buildVisionProviders, parseVisionChain } from '../../../src/infrastructure/clients/vision/provider-chain';
import { TICKET_SYSTEM_PROMPT } from '../../../src/infrastructure/clients/vision/prompt';
import { loadConfig, ConfigError } from '../../../src/core/config';
import { GOLDEN_JSON, IMAGE } from '../../helpers/vision';

function clientAnswering(response: Response | (() => never), capture?: (url: string, init: RequestInit) => void) {
  return new OpenAICompatibleVisionClient({
    provider: 'groq',
    model: 'qwen/qwen3.8-27b',
    baseUrl: 'https://api.groq.com/openai/v1/',
    apiKey: 'test-key',
    timeoutMs: 1000,
    extraHeaders: { 'X-Title': 'Loto Checker' },
    fetchImpl: async (url, init) => {
      capture?.(String(url), init ?? {});
      if (typeof response === 'function') return response();
      return response;
    },
  });
}

const completion = (content: unknown) =>
  new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), { status: 200 });

describe('OpenAICompatibleVisionClient', () => {
  it('sends the prompt and the photo as a data URL, at temperature 0 in JSON mode', async () => {
    let sent: { url: string; init: RequestInit } | undefined;
    const client = clientAnswering(completion(JSON.stringify(GOLDEN_JSON)), (url, init) => {
      sent = { url, init };
    });
    const result = await client.read(IMAGE);
    expect(result).toMatchObject({ ok: true, slotId: 'groq:qwen/qwen3.8-27b', content: GOLDEN_JSON });

    expect(sent?.url).toBe('https://api.groq.com/openai/v1/chat/completions');
    const headers = new Headers(sent?.init.headers);
    expect(headers.get('Authorization')).toBe('Bearer test-key');
    expect(headers.get('X-Title')).toBe('Loto Checker');
    const body = JSON.parse(String(sent?.init.body));
    expect(body).toMatchObject({ model: 'qwen/qwen3.8-27b', temperature: 0, response_format: { type: 'json_object' } });
    expect(body.messages[0]).toEqual({ role: 'system', content: TICKET_SYSTEM_PROMPT });
    expect(body.messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } });
  });

  it('accepts JSON wrapped in a markdown fence, or given as text parts', async () => {
    expect((await clientAnswering(completion('```json\n{"zeed":"36679"}\n```')).read(IMAGE)).ok).toBe(true);
    expect((await clientAnswering(completion([{ type: 'text', text: '{"zeed":"36679"}' }])).read(IMAGE)).ok).toBe(true);
  });

  it.each([
    [new Response('slow down', { status: 429, headers: { 'Retry-After': '30' } }), 'rate_limited', 30],
    [new Response('overloaded', { status: 503 }), 'server_error', null],
    [new Response('bad key', { status: 401 }), 'auth', null],
    [new Response('<html>oops</html>', { status: 200 }), 'bad_response', null],
    [completion('I cannot read this ticket, sorry.'), 'bad_response', null],
  ])('classifies a failure (%#)', async (response, kind, retryAfterSec) => {
    const result = await clientAnswering(response).read(IMAGE);
    expect(result).toMatchObject({ ok: false, kind, retryAfterSec });
  });

  it('a timeout is reported as such', async () => {
    const timeout = () => {
      throw new DOMException('timed out', 'TimeoutError');
    };
    expect(await clientAnswering(timeout).read(IMAGE)).toMatchObject({ ok: false, kind: 'timeout' });
  });

  it('a timeout while the answer is still downloading is a timeout too, not a crash', async () => {
    const stalledBody = new ReadableStream({
      start(controller) {
        controller.error(new DOMException('timed out', 'TimeoutError'));
      },
    });
    const result = await clientAnswering(new Response(stalledBody, { status: 200 })).read(IMAGE);
    expect(result).toMatchObject({ ok: false, kind: 'timeout' });
  });

  it('extractJsonObject ignores chatter around the object', () => {
    expect(extractJsonObject('Here you go: {"a":1} hope it helps')).toEqual({ a: 1 });
    expect(extractJsonObject('[1,2]')).toBeNull();
    expect(extractJsonObject('nothing')).toBeNull();
  });
});

describe('provider chain (VISION_PROVIDERS)', () => {
  it('splits on the first colon only, so OpenRouter ":free" ids survive', () => {
    expect(parseVisionChain('groq:qwen/qwen3.8-27b, openrouter:nvidia/nemotron-3.5-super-vl:free')).toEqual({
      entries: [
        { provider: 'groq', model: 'qwen/qwen3.8-27b' },
        { provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free' },
      ],
      problems: [],
    });
  });

  it('reports bad entries, and config refuses them', () => {
    expect(parseVisionChain('mistral:pixtral,gemini').problems).toEqual([
      'unknown provider "mistral" in "mistral:pixtral"',
      '"gemini" should look like provider:model',
    ]);
    expect(() => loadConfig({ VISION_PROVIDERS: 'mistral:pixtral' })).toThrow(ConfigError);
  });

  it('skips models whose API key is missing', () => {
    const { entries } = parseVisionChain('groq:a,gemini:b');
    const { providers, missingKeys } = buildVisionProviders(entries, { GROQ_API_KEY: 'k' }, 1000);
    expect(providers.map((p) => p.slotId)).toEqual(['groq:a']);
    expect(missingKeys).toEqual(['gemini:b (no GEMINI_API_KEY)']);
  });
});
