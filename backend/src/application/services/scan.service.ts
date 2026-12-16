import type { ApiConfig } from '../../core/config';
import { LIMIT_AR, RETAKE_AR, RETAKE_TIPS_AR } from '../../domain/display-ar';
import { beirutDay } from '../../domain/schedule';
import type { VisionImage } from '../../infrastructure/clients_interfaces/vision-provider.interface';
import type { User } from '../../infrastructure/models/user.model';
import type { IUsageRepository } from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type { ScanOutcomeDto } from '../dto/api.dto';
import { AppError, ForbiddenError } from '../exceptions';
import type { IActivityService, IScanService, ITicketService } from '../services_interfaces/api.services.interface';
import type { IVisionConsensusService } from '../services_interfaces/vision-consensus.service.interface';

export interface ScanServiceDeps {
  vision: IVisionConsensusService;
  tickets: ITicketService;
  usage: IUsageRepository;
  activity: IActivityService;
  config: ApiConfig;
}

/**
 * POST /v1/scan: limits first (they protect the free AI quotas), then the vision pipeline,
 * then a ticket. A scan that no AI model could answer is not counted against anyone.
 */
export class ScanService implements IScanService {
  constructor(private readonly d: ScanServiceDeps) {}

  async scan(user: User, image: VisionImage, now: Date): Promise<ScanOutcomeDto> {
    if (user.status === 'pending') {
      throw new ForbiddenError('account_pending', 'Waiting for approval', 'حسابك ناطر موافقة المسؤول.');
    }
    const day = beirutDay(now);

    const everyone = await this.d.usage.incrementGlobal(day);
    if (everyone > this.d.config.globalScanCapPerDay) {
      await this.d.usage.decrementGlobal(day);
      await this.d.activity.record(user.id, 'global_cap', { day, cap: this.d.config.globalScanCapPerDay }, now);
      throw new AppError('busy_today', 'Daily scan capacity reached', 429, undefined, LIMIT_AR.busy_today);
    }
    const mine = await this.d.usage.incrementUser(user.id, day);
    if (mine > this.d.config.scanLimitPerUserPerDay) {
      await this.d.usage.decrementUser(user.id, day);
      await this.d.usage.decrementGlobal(day);
      await this.d.activity.record(user.id, 'scan_limit', { day, limit: this.d.config.scanLimitPerUserPerDay }, now);
      throw new AppError('daily_limit', 'Daily scan limit reached', 429, undefined, LIMIT_AR.daily_limit);
    }

    const result = await this.d.vision.read(image, now);

    if (result.kind === 'unavailable') {
      await this.d.usage.decrementUser(user.id, day);
      await this.d.usage.decrementGlobal(day);
      await this.d.activity.record(user.id, 'scan_unavailable', { attempts: result.attempts }, now);
      throw new AppError('reading_unavailable', 'No reading service answered', 503, undefined, LIMIT_AR.reading_unavailable);
    }

    if (result.kind === 'retake') {
      await this.d.activity.record(user.id, 'scan_retake', { reason: result.reason, attempts: result.attempts }, now);
      return { kind: 'retake', reason: result.reason, message: RETAKE_AR[result.reason], tips: RETAKE_TIPS_AR };
    }

    const ticket = await this.d.tickets.createFromReading(user, result, now);
    await this.d.activity.record(
      user.id,
      'scan',
      {
        ticketId: ticket.id,
        drawNumber: ticket.drawFrom,
        lines: ticket.lines,
        zeed: ticket.zeed,
        agreed: result.agreed,
        uncertainFields: result.uncertainFields,
        models: result.attempts.filter((a) => a.outcome === 'read').map((a) => a.slotId),
      },
      now,
    );
    return { kind: 'ticket', ticket };
  }
}
