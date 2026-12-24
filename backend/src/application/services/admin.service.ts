import type { ApiConfig } from '../../core/config';
import {
  AMOUNT_UNKNOWN_AR,
  TIER_LABEL_AR,
  VERDICT_BADGE_AR,
  ZEED_TIER_LABEL_AR,
  formatLbp,
} from '../../domain/display-ar';
import { beirutDay, beirutLocalToUtc } from '../../domain/schedule';
import { PRIZE_TIERS } from '../../enums/prize-tier';
import type { UserStatus } from '../../enums/user';
import type { User } from '../../infrastructure/models/user.model';
import type {
  IAdminRepository,
  ISessionRepository,
  IUserRepository,
} from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type {
  IDrawCheckRepository,
  IDrawRepository,
} from '../../infrastructure/repositories_interfaces/draw.repository.interface';
import type { IProviderHealthRepository } from '../../infrastructure/repositories_interfaces/provider-health.repository.interface';
import { type UserDto, toUserDto } from '../dto/api.dto';
import { AppError, NotFoundError } from '../exceptions';
import type { IActivityService, IAdminService, IPickService } from '../services_interfaces/api.services.interface';

export interface AdminServiceDeps {
  admin: IAdminRepository;
  users: IUserRepository;
  sessions: ISessionRepository;
  draws: IDrawRepository;
  drawChecks: IDrawCheckRepository;
  providerHealth: IProviderHealthRepository;
  activity: IActivityService;
  picks: IPickService;
  config: ApiConfig;
}

const DAY_MS = 86_400_000;

/** Read models for the admin dashboard (sign-ups and activity, wins, problems), plus blocking. */
export class AdminService implements IAdminService {
  constructor(private readonly d: AdminServiceDeps) {}

  async overview(now: Date) {
    const day = beirutDay(now);
    const counts = await this.d.admin.overview(
      day,
      beirutLocalToUtc(day, 0, 0).toISOString(),
      new Date(now.getTime() - 30 * DAY_MS).toISOString(),
    );
    const latest = await this.d.draws.latest();
    return {
      ...counts,
      day,
      scanCapPerDay: this.d.config.globalScanCapPerDay,
      scanLimitPerUserPerDay: this.d.config.scanLimitPerUserPerDay,
      signupMode: this.d.config.signupMode,
      latestDraw: latest
        ? { drawNumber: latest.result.drawNumber, drawDate: latest.result.drawDate, status: latest.status }
        : null,
    };
  }

  async users(options: { limit: number; offset: number; status?: UserStatus }, now: Date) {
    const rows = await this.d.admin.users({ ...options, day: beirutDay(now) });
    return rows.map((r) => ({
      ...toUserDto(r.user),
      createdAt: r.user.createdAt,
      lastSeenAt: r.user.lastSeenAt,
      tickets: r.tickets,
      scansToday: r.scansToday,
      lastActivityAt: r.lastActivityAt,
    }));
  }

  async setUserStatus(admin: User, userId: string, status: UserStatus, now: Date): Promise<UserDto> {
    if (userId === admin.id) throw new AppError('own_account', 'You cannot change your own account status', 400);
    const user = await this.d.users.findById(userId);
    if (!user) throw new NotFoundError('User not found');
    await this.d.users.update(userId, { status });
    if (status === 'blocked') await this.d.sessions.deleteAllForUser(userId);
    const type = status === 'blocked' ? 'blocked' : user.status === 'pending' ? 'approved' : 'unblocked';
    await this.d.activity.record(userId, type, { by: admin.email }, now);
    return toUserDto({ ...user, status });
  }

  async wins(options: { limit: number; drawNumber?: number }) {
    const rows = await this.d.admin.wins(options);
    return rows.map((w) => ({
      drawNumber: w.drawNumber,
      ticketId: w.ticketId,
      user: { id: w.userId, name: w.userName, email: w.userEmail },
      verdict: w.verdict,
      label: VERDICT_BADGE_AR[w.verdict],
      drawStatus: w.drawStatus,
      total: w.totalKnown && w.totalLbp !== null ? formatLbp(w.totalLbp) : AMOUNT_UNKNOWN_AR,
      prizes: [
        ...PRIZE_TIERS.filter((t) => w.result.tierCounts[t] > 0).map(
          (t) => `${TIER_LABEL_AR[t]} × ${w.result.tierCounts[t]}`,
        ),
        ...(w.result.zeed?.tiersPaid.map((t) => `زيد: ${ZEED_TIER_LABEL_AR[t]}`) ?? []),
      ],
      checkedAt: w.checkedAt,
    }));
  }

  /** Everything that may need the admin: stuck tickets, results-site trouble, AI models down, failed pushes, a late pick. */
  async problems(now: Date) {
    const [stale, drawIssues, unconfirmed, health, notifyFailed, unavailable, capHits, latePick] = await Promise.all([
      this.d.admin.staleNeedsConfirm(new Date(now.getTime() - 2 * 3_600_000).toISOString(), 20),
      this.d.drawChecks.recent(20, ['conflict', 'source_error']),
      this.d.draws.listByStatus('single_source', 10),
      this.d.providerHealth.all(),
      this.d.activity.list({ limit: 20, type: 'notify_failed' }),
      this.d.activity.list({ limit: 20, type: 'scan_unavailable' }),
      this.d.activity.list({ limit: 5, type: 'global_cap' }),
      this.d.picks.late(now),
    ]);
    return {
      ticketsStuckOnConfirm: stale,
      resultsSiteIssues: drawIssues.map((c) => ({
        drawNumber: c.drawNumber,
        outcome: c.outcome,
        checkedAt: c.checkedAt,
        detail: c.detail,
      })),
      unconfirmedDraws: unconfirmed.map((d) => ({ drawNumber: d.result.drawNumber, drawDate: d.result.drawDate })),
      aiModelsOnCooldown: [...health.values()]
        .filter((h) => h.cooldownUntil && Date.parse(h.cooldownUntil) > now.getTime())
        .map((h) => ({ model: h.slotId, until: h.cooldownUntil, lastError: h.lastError })),
      failedNotifications: notifyFailed,
      scansNoModelAnswered: unavailable,
      dailyCapReached: capHits,
      latePicks: latePick ? [latePick] : [],
    };
  }
}
