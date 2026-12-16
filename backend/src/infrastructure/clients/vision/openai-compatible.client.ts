import type {
  IVisionProvider,
  VisionCallResult,
  VisionFailureKind,
  VisionImage,
  VisionProviderName,
} from '../../clients_interfaces/vision-provider.interface';
import { TICKET_SYSTEM_PROMPT, TICKET_USER_TEXT } from './prompt';

export interface OpenAICompatibleOptions {
  provider: VisionProviderName;
  model: string;
  /** Ends with "/"; "chat/completions" is appended. */
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  /** Per-provider request quirks, merged into the body. */
  extraBody?: Record<string, unknown>;
  extraHeaders?: Record<string, string>;
  fetchImpl?: typeof fetch;
}

/** Strip markdown fences or chatter around a JSON object and parse it. null if there's no object. */
export function extractJsonObject(text: string): unknown | null {
  const unfenced = text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  for (const candidate of [unfenced, unfenced.slice(unfenced.indexOf('{'), unfenced.lastIndexOf('}') + 1)]) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function failureKind(status: number): VisionFailureKind {
  if (status === 429) return 'rate_limited';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 500) return 'server_error';
  return 'bad_response';
}

/** The message content as text: a string, or an array of text parts. */
function contentText(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('');
  }
  return null;
}

/**
 * One adapter for every provider: Gemini, Groq and OpenRouter all speak the OpenAI
 * chat/completions dialect. Temperature 0 and JSON mode; the image goes as a data URL.
 */
export class OpenAICompatibleVisionClient implements IVisionProvider {
  readonly slotId: string;
  readonly provider: VisionProviderName;
  readonly model: string;

  constructor(private readonly o: OpenAICompatibleOptions) {
    this.provider = o.provider;
    this.model = o.model;
    this.slotId = `${o.provider}:${o.model}`;
  }

  async read(image: VisionImage): Promise<VisionCallResult> {
    const started = Date.now();
    const fail = (
      kind: VisionFailureKind,
      message: string,
      status: number | null = null,
      retryAfterSec: number | null = null,
    ): VisionCallResult => ({ ok: false, slotId: this.slotId, kind, status, retryAfterSec, message, ms: Date.now() - started });

    const body = {
      model: this.o.model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: TICKET_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: TICKET_USER_TEXT },
            { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.base64}` } },
          ],
        },
      ],
      ...this.o.extraBody,
    };

    let res: Response;
    let text: string;
    try {
      res = await (this.o.fetchImpl ?? fetch)(`${this.o.baseUrl}chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.o.apiKey}`,
          'Content-Type': 'application/json',
          ...this.o.extraHeaders,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.o.timeoutMs),
      });
      // Inside the try: the timeout can also fire while the body is still arriving.
      text = await res.text();
    } catch (err) {
      const name = (err as Error).name;
      return name === 'TimeoutError' || name === 'AbortError'
        ? fail('timeout', `no answer within ${this.o.timeoutMs} ms`)
        : fail('network', (err as Error).message);
    }
    if (!res.ok) {
      const retryAfter = Number(res.headers.get('retry-after'));
      return fail(
        failureKind(res.status),
        `HTTP ${res.status}: ${text.slice(0, 200)}`,
        res.status,
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
      );
    }

    let payload: { choices?: { message?: { content?: unknown } }[] };
    try {
      payload = JSON.parse(text);
    } catch {
      return fail('bad_response', 'response is not JSON', res.status);
    }
    const content = contentText(payload.choices?.[0]?.message?.content);
    if (content === null) return fail('bad_response', 'no message content', res.status);
    const parsed = extractJsonObject(content);
    if (parsed === null) return fail('bad_response', `content is not a JSON object: ${content.slice(0, 120)}`, res.status);
    return { ok: true, slotId: this.slotId, content: parsed, ms: Date.now() - started };
  }
}
