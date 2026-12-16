export const VISION_PROVIDER_NAMES = ['gemini', 'groq', 'openrouter'] as const;
export type VisionProviderName = (typeof VISION_PROVIDER_NAMES)[number];

export interface VisionImage {
  /** Base64 of the (already resized) photo, passed through untouched. */
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export type VisionFailureKind = 'rate_limited' | 'server_error' | 'timeout' | 'network' | 'auth' | 'bad_response';

export type VisionCallResult =
  | { ok: true; slotId: string; content: unknown; ms: number }
  | {
      ok: false;
      slotId: string;
      kind: VisionFailureKind;
      status: number | null;
      /** From a Retry-After header, when the provider sends one. */
      retryAfterSec: number | null;
      message: string;
      ms: number;
    };

/** One configured model at one provider ("slot"), e.g. "groq:qwen/qwen3.8-27b". */
export interface IVisionProvider {
  readonly slotId: string;
  readonly provider: VisionProviderName;
  readonly model: string;
  /** Sends the photo with the ticket prompt; returns the model's JSON object (not yet validated). */
  read(image: VisionImage): Promise<VisionCallResult>;
}
