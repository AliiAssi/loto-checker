import type {
  IVisionProvider,
  VisionCallResult,
  VisionFailureKind,
  VisionImage,
  VisionProviderName,
} from '../../src/infrastructure/clients_interfaces/vision-provider.interface';
import type { ProviderHealth } from '../../src/infrastructure/models/provider-health.model';
import type { IProviderHealthRepository } from '../../src/infrastructure/repositories_interfaces/provider-health.repository.interface';

/** The golden ticket as a model returns it (lines as printed: descending). */
export const GOLDEN_JSON = {
  is_loto_ticket: true,
  legible: true,
  draw_number: 2475,
  sales_point: 2500,
  draw_date: '2026-12-14',
  sale_date: '2026-12-14',
  draw_range: null,
  lines: [[40, 33, 26, 21, 13, 7]],
  zeed: '36679',
  serial: '03356 0092215 - 31136351 19',
  ticket_flags: ['NON'],
  uncertain_fields: [],
  notes: '',
};

export const golden = (overrides: Record<string, unknown> = {}) => ({ ...GOLDEN_JSON, ...overrides });

export const IMAGE: VisionImage = { base64: 'AAAA', mimeType: 'image/jpeg' };

type Answer = { content: unknown } | { fail: VisionFailureKind; retryAfterSec?: number };

/** A scripted model: answers with the given JSON, or fails the given way. */
export class FakeVisionProvider implements IVisionProvider {
  calls = 0;
  readonly slotId: string;

  constructor(
    readonly provider: VisionProviderName,
    readonly model: string,
    private readonly answer: Answer,
  ) {
    this.slotId = `${provider}:${model}`;
  }

  async read(): Promise<VisionCallResult> {
    this.calls++;
    if ('content' in this.answer) return { ok: true, slotId: this.slotId, content: this.answer.content, ms: 5 };
    return {
      ok: false,
      slotId: this.slotId,
      kind: this.answer.fail,
      status: null,
      retryAfterSec: this.answer.retryAfterSec ?? null,
      message: this.answer.fail,
      ms: 5,
    };
  }
}

export const reads = (provider: VisionProviderName, model: string, content: unknown) =>
  new FakeVisionProvider(provider, model, { content });
export const fails = (provider: VisionProviderName, model: string, fail: VisionFailureKind, retryAfterSec?: number | undefined) =>
  new FakeVisionProvider(provider, model, retryAfterSec === undefined ? { fail } : { fail, retryAfterSec });

export class InMemoryProviderHealth implements IProviderHealthRepository {
  readonly rows = new Map<string, ProviderHealth>();

  async all() {
    return new Map(this.rows);
  }

  async recordFailure(slotId: string, error: string, cooldownUntil: string | null, now: string) {
    const prev = this.rows.get(slotId);
    this.rows.set(slotId, {
      slotId,
      cooldownUntil,
      consecutiveFailures: (prev?.consecutiveFailures ?? 0) + 1,
      lastError: error,
      lastSuccessAt: prev?.lastSuccessAt ?? null,
      updatedAt: now,
    });
  }

  async recordSuccess(slotId: string, now: string) {
    this.rows.set(slotId, {
      slotId,
      cooldownUntil: null,
      consecutiveFailures: 0,
      lastError: null,
      lastSuccessAt: now,
      updatedAt: now,
    });
  }
}
