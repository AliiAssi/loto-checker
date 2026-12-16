import {
  type IVisionProvider,
  VISION_PROVIDER_NAMES,
  type VisionProviderName,
} from '../../clients_interfaces/vision-provider.interface';
import { OpenAICompatibleVisionClient } from './openai-compatible.client';

export type VisionKeyName = 'GEMINI_API_KEY' | 'GROQ_API_KEY' | 'OPENROUTER_API_KEY';

interface ProviderDef {
  baseUrl: string;
  keyName: VisionKeyName;
  extraHeaders?: Record<string, string>;
}

/** Every provider speaks OpenAI chat/completions; only the address and key differ. */
export const VISION_PROVIDER_DEFS: Record<VisionProviderName, ProviderDef> = {
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', keyName: 'GEMINI_API_KEY' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1/', keyName: 'GROQ_API_KEY' },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api/v1/',
    keyName: 'OPENROUTER_API_KEY',
    extraHeaders: { 'X-Title': 'Loto Checker' },
  },
};

export interface ChainEntry {
  provider: VisionProviderName;
  model: string;
}

/**
 * "groq:qwen/qwen3.8-27b,openrouter:nvidia/nemotron-3.5-super-vl:free" → entries.
 * Split on the FIRST colon only: OpenRouter model ids contain one (":free").
 */
export function parseVisionChain(spec: string): { entries: ChainEntry[]; problems: string[] } {
  const entries: ChainEntry[] = [];
  const problems: string[] = [];
  for (const raw of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const colon = raw.indexOf(':');
    const provider = raw.slice(0, colon) as VisionProviderName;
    const model = raw.slice(colon + 1).trim();
    if (colon < 1 || !model) problems.push(`"${raw}" should look like provider:model`);
    else if (!VISION_PROVIDER_NAMES.includes(provider)) problems.push(`unknown provider "${provider}" in "${raw}"`);
    else entries.push({ provider, model });
  }
  return { entries, problems };
}

/** Build the clients for every chain entry that has an API key; the others are skipped (and reported). */
export function buildVisionProviders(
  entries: ChainEntry[],
  keys: Partial<Record<VisionKeyName, string>>,
  timeoutMs: number,
): { providers: IVisionProvider[]; missingKeys: string[] } {
  const providers: IVisionProvider[] = [];
  const missingKeys: string[] = [];
  for (const { provider, model } of entries) {
    const def = VISION_PROVIDER_DEFS[provider];
    const apiKey = keys[def.keyName];
    if (!apiKey) {
      missingKeys.push(`${provider}:${model} (no ${def.keyName})`);
      continue;
    }
    providers.push(
      new OpenAICompatibleVisionClient({
        provider,
        model,
        baseUrl: def.baseUrl,
        apiKey,
        timeoutMs,
        ...(def.extraHeaders ? { extraHeaders: def.extraHeaders } : {}),
      }),
    );
  }
  return { providers, missingKeys };
}
