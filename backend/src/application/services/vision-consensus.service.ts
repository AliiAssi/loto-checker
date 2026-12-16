import type { AppConfig } from '../../core/config';
import type { Logger } from '../../core/logging';
import { type TicketFields, validateTicket } from '../../domain/validate';
import type {
  IVisionProvider,
  VisionCallResult,
  VisionImage,
} from '../../infrastructure/clients_interfaces/vision-provider.interface';
import type { ProviderHealth } from '../../infrastructure/models/provider-health.model';
import type {
  IDrawCalendarRepository,
  IDrawRepository,
} from '../../infrastructure/repositories_interfaces/draw.repository.interface';
import type { IProviderHealthRepository } from '../../infrastructure/repositories_interfaces/provider-health.repository.interface';
import type { ProviderAttempt, ScanReadingResult, TicketReading } from '../dto/ticket-reading.dto';
import type { IVisionConsensusService } from '../services_interfaces/vision-consensus.service.interface';
import { loadDrawCalendar } from './draw-calendar.loader';
import { disagreements, voteReadings } from './reading-vote';
import { normalizeReading } from './ticket-reading.normalizer';

export interface VisionConsensusDeps {
  providers: IVisionProvider[];
  health: IProviderHealthRepository;
  calendar: IDrawCalendarRepository;
  draws: IDrawRepository;
  config: AppConfig;
  logger: Logger;
}

type Read = { slotId: string; reading: TicketReading };

/** First provider, then the next one from a DIFFERENT provider if possible (more independent), then the rest. */
export function orderForConsensus(providers: IVisionProvider[]): IVisionProvider[] {
  const [first, ...rest] = providers;
  if (!first) return [];
  const secondIndex = rest.findIndex((p) => p.provider !== first.provider);
  if (secondIndex <= 0) return [first, ...rest];
  const second = rest[secondIndex] as IVisionProvider;
  return [first, second, ...rest.filter((_, i) => i !== secondIndex)];
}

/** Ticket types with no real photo in the accuracy eval yet: several lines, system lines, several draws. */
export function isUnprovenTicketType(reading: TicketReading): boolean {
  return reading.lines.length > 1 || reading.lines.some((l) => l.length > 6) || reading.drawRange !== null;
}

function toTicketFields(r: TicketReading): TicketFields {
  return {
    drawNumber: r.drawNumber,
    salesPoint: r.salesPoint,
    drawDate: r.drawDate,
    saleDate: r.saleDate,
    drawRange: r.drawRange,
    lines: r.lines,
    zeed: r.zeed,
    flags: r.flags,
  };
}

/** The most usable reading first: its values are kept where the models don't agree. */
const usable = (r: TicketReading) => (r.isLotoTicket && r.legible && r.lines.length > 0 ? 0 : 1);

/**
 * The reliability pipeline:
 * 1. ask the first two healthy models in parallel (falling back down the chain on failure);
 * 2. if they disagree, ask one more as tie-breaker and take a majority per field;
 * 3. run the deterministic checks;
 * 4. anything without a majority or failing a check goes to the confirm screen, highlighted.
 */
export class VisionConsensusService implements IVisionConsensusService {
  constructor(private readonly d: VisionConsensusDeps) {}

  async read(image: VisionImage, now: Date): Promise<ScanReadingResult> {
    const attempts: ProviderAttempt[] = [];
    const health = await this.safeHealth();
    const available: IVisionProvider[] = [];
    for (const provider of this.d.providers) {
      const h = health.get(provider.slotId);
      if (h?.cooldownUntil && Date.parse(h.cooldownUntil) > now.getTime()) {
        attempts.push({ slotId: provider.slotId, outcome: 'skipped_cooldown', message: h.lastError ?? '' });
      } else {
        available.push(provider);
      }
    }

    const queue = orderForConsensus(available);
    const tryOne = (p: IVisionProvider) => this.tryProvider(p, image, now, health, attempts);
    const reads: Read[] = (await Promise.all(queue.splice(0, 2).map(tryOne))).filter((r): r is Read => r !== null);
    while (reads.length < 2 && queue.length > 0) {
      const r = await tryOne(queue.shift() as IVisionProvider);
      if (r) reads.push(r);
    }
    if (reads.length === 0) return { kind: 'unavailable', attempts };

    if (reads.length >= 2 && disagreements((reads[0] as Read).reading, (reads[1] as Read).reading).length > 0) {
      while (queue.length > 0) {
        const r = await tryOne(queue.shift() as IVisionProvider);
        if (r) {
          reads.push(r);
          break;
        }
      }
    }

    const readings = reads.map((r) => r.reading);
    const majority = (test: (r: TicketReading) => boolean) => readings.filter(test).length > readings.length / 2;
    if (majority((r) => !r.isLotoTicket)) return { kind: 'retake', reason: 'not_a_ticket', attempts };
    if (majority((r) => !r.legible)) return { kind: 'retake', reason: 'illegible', attempts };

    const { reading, uncertain } = voteReadings([...readings].sort((a, b) => usable(a) - usable(b)));

    const calendar = await loadDrawCalendar(this.d.calendar, this.d.draws, this.d.logger);
    const issues = validateTicket(toTicketFields(reading), { calendar, ...this.d.config.validation });

    const uncertainFields = new Set([...uncertain, ...issues.map((i) => i.field)]);
    if (readings.length === 1) {
      // Nothing to compare against: the customer checks the important numbers.
      for (const f of ['lines', 'draw_number', ...(reading.zeed ? ['zeed'] : [])]) uncertainFields.add(f);
    }
    if (this.d.config.vision.unprovenTypesNeedConfirm && isUnprovenTicketType(reading)) uncertainFields.add('ticket_type');

    return {
      kind: 'reading',
      reading,
      uncertainFields: [...uncertainFields],
      issues,
      agreed: readings.length >= 2 && uncertainFields.size === 0,
      readingsUsed: readings.length,
      attempts,
    };
  }

  private async tryProvider(
    provider: IVisionProvider,
    image: VisionImage,
    now: Date,
    health: Map<string, ProviderHealth>,
    attempts: ProviderAttempt[],
  ): Promise<Read | null> {
    const result = await provider.read(image);
    if (!result.ok) {
      attempts.push({ slotId: provider.slotId, outcome: 'failed', ms: result.ms, failure: result.kind, message: result.message });
      await this.recordFailure(provider.slotId, result, now, health);
      return null;
    }
    const normalized = normalizeReading(result.content);
    if (!normalized.ok) {
      attempts.push({ slotId: provider.slotId, outcome: 'unusable_answer', ms: result.ms, message: normalized.error });
      await this.recordFailure(provider.slotId, { kind: 'bad_response', retryAfterSec: null, message: normalized.error }, now, health);
      return null;
    }
    attempts.push({ slotId: provider.slotId, outcome: 'read', ms: result.ms });
    await this.safely(() => this.d.health.recordSuccess(provider.slotId, now.toISOString()));
    return { slotId: provider.slotId, reading: normalized.reading };
  }

  /** Rate limits and outages put a model on cooldown, so the next scans skip it. */
  private async recordFailure(
    slotId: string,
    failure: Pick<Extract<VisionCallResult, { ok: false }>, 'kind' | 'retryAfterSec' | 'message'>,
    now: Date,
    health: Map<string, ProviderHealth>,
  ): Promise<void> {
    const c = this.d.config.vision.cooldownMinutes;
    const failuresInARow = (health.get(slotId)?.consecutiveFailures ?? 0) + 1;
    let minutes = 0;
    switch (failure.kind) {
      case 'rate_limited':
        // Per-minute limits (Groq's tokens/minute) clear fast: trust Retry-After when given.
        minutes = failure.retryAfterSec ? Math.max(1, failure.retryAfterSec / 60) : c.rateLimited;
        break;
      case 'auth':
        minutes = c.auth;
        break;
      case 'server_error':
      case 'timeout':
      case 'network':
        minutes = c.error;
        break;
      case 'bad_response':
        minutes = failuresInARow >= 3 ? c.error : 0; // one odd answer isn't an outage
        break;
    }
    const until = minutes > 0 ? new Date(now.getTime() + minutes * 60_000).toISOString() : null;
    this.d.logger.warn('vision model failed', { slotId, kind: failure.kind, cooldownUntil: until });
    await this.safely(() =>
      this.d.health.recordFailure(slotId, `${failure.kind}: ${failure.message}`, until, now.toISOString()),
    );
  }

  private async safeHealth(): Promise<Map<string, ProviderHealth>> {
    try {
      return await this.d.health.all();
    } catch (err) {
      this.d.logger.warn('could not read provider health; trying every model', { error: (err as Error).message });
      return new Map();
    }
  }

  /** Health bookkeeping must never break a scan. */
  private async safely(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err) {
      this.d.logger.warn('provider health update failed', { error: (err as Error).message });
    }
  }
}
