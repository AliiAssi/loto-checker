import type { Logger } from '../../core/logging';
import type { ActivityType } from '../../enums/activity-type';
import type { ActivityEntry } from '../../infrastructure/models/activity.model';
import type { IActivityRepository } from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type { IActivityService } from '../services_interfaces/api.services.interface';

export class ActivityService implements IActivityService {
  constructor(
    private readonly repo: IActivityRepository,
    private readonly logger: Logger,
  ) {}

  record(
    userId: string | null,
    type: ActivityType,
    payload: Record<string, unknown> | undefined,
    now: Date,
  ): Promise<void> {
    return this.recordMany([{ userId, type, ...(payload ? { payload } : {}) }], now);
  }

  async recordMany(entries: Omit<ActivityEntry, 'id' | 'createdAt'>[], now: Date): Promise<void> {
    try {
      await this.repo.add(entries.map((e) => ({ ...e, createdAt: now.toISOString() })));
    } catch (err) {
      const types = [...new Set(entries.map((e) => e.type))];
      this.logger.warn('activity log write failed', { types, entries: entries.length, error: (err as Error).message });
    }
  }

  list(options: { limit: number; beforeId?: number; type?: ActivityType; userId?: string }): Promise<ActivityEntry[]> {
    return this.repo.list(options);
  }
}
