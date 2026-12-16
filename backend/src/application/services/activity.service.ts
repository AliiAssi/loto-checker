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

  async record(
    userId: string | null,
    type: ActivityType,
    payload: Record<string, unknown> | undefined,
    now: Date,
  ): Promise<void> {
    try {
      await this.repo.add({ userId, type, ...(payload ? { payload } : {}), createdAt: now.toISOString() });
    } catch (err) {
      this.logger.warn('activity log write failed', { type, error: (err as Error).message });
    }
  }

  list(options: { limit: number; beforeId?: number; type?: ActivityType; userId?: string }): Promise<ActivityEntry[]> {
    return this.repo.list(options);
  }
}
