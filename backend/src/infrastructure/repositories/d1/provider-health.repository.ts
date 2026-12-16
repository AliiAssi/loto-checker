import type { ProviderHealth, ProviderHealthRow } from '../../models/provider-health.model';
import type { IProviderHealthRepository } from '../../repositories_interfaces/provider-health.repository.interface';

export class D1ProviderHealthRepository implements IProviderHealthRepository {
  constructor(private readonly db: D1Database) {}

  async all(): Promise<Map<string, ProviderHealth>> {
    const { results } = await this.db.prepare('SELECT * FROM provider_health').all<ProviderHealthRow>();
    return new Map(
      results.map((r) => [
        r.slot_id,
        {
          slotId: r.slot_id,
          cooldownUntil: r.cooldown_until,
          consecutiveFailures: r.consecutive_failures,
          lastError: r.last_error,
          lastSuccessAt: r.last_success_at,
          updatedAt: r.updated_at,
        },
      ]),
    );
  }

  async recordFailure(slotId: string, error: string, cooldownUntil: string | null, now: string): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO provider_health (slot_id, cooldown_until, consecutive_failures, last_error, updated_at)
         VALUES (?, ?, 1, ?, ?)
         ON CONFLICT (slot_id) DO UPDATE SET
           cooldown_until = excluded.cooldown_until,
           consecutive_failures = provider_health.consecutive_failures + 1,
           last_error = excluded.last_error,
           updated_at = excluded.updated_at`,
      )
      .bind(slotId, cooldownUntil, error.slice(0, 300), now)
      .run();
  }

  async recordSuccess(slotId: string, now: string): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO provider_health (slot_id, cooldown_until, consecutive_failures, last_success_at, updated_at)
         VALUES (?, NULL, 0, ?, ?)
         ON CONFLICT (slot_id) DO UPDATE SET
           cooldown_until = NULL, consecutive_failures = 0,
           last_success_at = excluded.last_success_at, updated_at = excluded.updated_at`,
      )
      .bind(slotId, now, now)
      .run();
  }
}
