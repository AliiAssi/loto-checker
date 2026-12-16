import type { ProviderHealth } from '../models/provider-health.model';

export interface IProviderHealthRepository {
  all(): Promise<Map<string, ProviderHealth>>;
  /** Counts the failure; cooldownUntil (ISO) makes scans skip this model until then. */
  recordFailure(slotId: string, error: string, cooldownUntil: string | null, now: string): Promise<void>;
  /** Resets the failure count and any cooldown. */
  recordSuccess(slotId: string, now: string): Promise<void>;
}
