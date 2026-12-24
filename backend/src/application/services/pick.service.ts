import type { PicksConfig } from '../../core/config';
import type { Logger } from '../../core/logging';
import {
  AMOUNT_UNKNOWN_AR,
  PICK_NOTE_AR,
  VERDICT_BADGE_AR,
  drawDayAr,
  drawTitleAr,
  formatLbp,
  pickPushAr,
} from '../../domain/display-ar';
import { drawInstantUtc, nextRegularDrawDate } from '../../domain/schedule';
import type { IPushSender } from '../../infrastructure/clients_interfaces/identity-push.interface';
import type { StoredDraw } from '../../infrastructure/models/draw.model';
import type { NextDrawPick, StoredPick } from '../../infrastructure/models/pick.model';
import type { User } from '../../infrastructure/models/user.model';
import type {
  IPickRepository,
  ISessionRepository,
  IUserRepository,
} from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type { IDrawRepository } from '../../infrastructure/repositories_interfaces/draw.repository.interface';
import type { NextPickDto, PicksDto } from '../dto/api.dto';
import { ValidationError } from '../exceptions';
import type { IActivityService, IPickService } from '../services_interfaces/api.services.interface';
import type { IMatchingService } from '../services_interfaces/matching.service.interface';

export interface PickDeps {
  push: IPushSender;
  picks: IPickRepository;
  draws: IDrawRepository;
  users: IUserRepository;
  sessions: ISessionRepository;
  activity: IActivityService;
  matching: IMatchingService;
  config: PicksConfig;
  logger: Logger;
}

/** About a year of draws. */
const SHOWN = 100;
/** GitHub makes the next pick at about 10:00 on the morning after a draw. From 12:30 on, it is late. */
const LATE_AFTER_HOURS = 17;

/** The predictor's numbers go to a few chosen accounts only: customers must not take them for a forecast. */
export class PickService implements IPickService {
  constructor(private readonly d: PickDeps) {}

  async receive(pick: NextDrawPick, now: Date): Promise<{ sent: number; alreadySent: boolean }> {
    const { drawNumber } = pick;
    if (await this.d.draws.get(drawNumber)) throw new ValidationError(`draw ${drawNumber} was already held`);
    const stored = await this.d.picks.add(pick, now.toISOString());
    if (stored.sentAt) return { sent: 0, alreadySent: true };

    const users = await Promise.all(this.d.config.emails.map((email) => this.d.users.findByEmail(email)));
    // Only an email that Google confirmed: a password account can hold somebody else's.
    const phones = await this.d.sessions.pushTokensForUsers(users.flatMap((u) => (u?.emailVerified ? [u.id] : [])));
    if (phones.length === 0) return { sent: 0, alreadySent: false };

    const last = (await this.d.picks.list(2)).find((p) => p.drawNumber < drawNumber && p.sentAt);
    const text = pickPushAr(stored, last ? await this.matchedBy(last) : null);
    const results = await this.d.push.send(phones.map((p) => ({ to: p.pushToken, ...text, data: { drawNumber } })));
    for (const r of results.filter((r) => r.deviceGone)) await this.d.sessions.clearPushToken(r.to);
    const reached = phones.filter((_, i) => results[i]?.ok).map((p) => p.userId);
    if (reached.length > 0) {
      await this.d.picks.markSent(drawNumber, reached, now.toISOString());
      await this.d.activity.record(null, 'pick_sent', { drawNumber, main: stored.main, phones: reached.length }, now);
    } else {
      this.d.logger.warn('pick push failed', { drawNumber, errors: results.map((r) => r.error) });
    }
    return { sent: reached.length, alreadySent: false };
  }

  async forUser({ email, emailVerified }: User, now: Date): Promise<NextPickDto | null> {
    if (!emailVerified || !this.d.config.emails.includes(email)) return null;
    const { latest, pick } = await this.upcoming();
    if (!latest || !pick) return null;
    const date = this.dayOf(pick.drawNumber, latest);
    if (now.getTime() >= drawInstantUtc(date).getTime()) return null;
    return { drawTitle: drawTitleAr(pick.drawNumber, null), drawDay: drawDayAr(date), main: pick.main, note: PICK_NOTE_AR };
  }

  async report(now: Date): Promise<PicksDto> {
    const [latest, picks] = await Promise.all([this.d.draws.latest(), this.d.picks.list(SHOWN)]);
    if (!latest) return { next: null, past: [], total: null };
    const held = latest.result.drawNumber;
    const pick = picks[0] && picks[0].drawNumber > held ? picks[0] : null;
    const next = pick?.drawNumber ?? held + 1;
    return {
      next: {
        drawNumber: next,
        day: drawDayAr(this.dayOf(next, latest)),
        pick: pick && (await this.withNames(pick)),
        lateUrl: !pick && this.isLate(latest, now) ? this.runsUrl() : null,
      },
      ...(await this.results(picks.filter((p) => p !== pick))),
    };
  }

  async late(now: Date): Promise<{ drawNumber: number; url: string } | null> {
    const { latest, pick } = await this.upcoming();
    if (!latest || pick || !this.isLate(latest, now)) return null;
    return { drawNumber: latest.result.drawNumber + 1, url: this.runsUrl() };
  }

  /** The last draw held, and the pick for a later one if it is here. */
  private async upcoming(): Promise<{ latest: StoredDraw | null; pick: StoredPick | null }> {
    const [latest, [newest]] = await Promise.all([this.d.draws.latest(), this.d.picks.list(1)]);
    return { latest, pick: latest && newest && newest.drawNumber > latest.result.drawNumber ? newest : null };
  }

  /** The day of a draw after `latest`, going by the usual draw days. */
  private dayOf(drawNumber: number, latest: StoredDraw): string {
    let date = latest.result.drawDate;
    for (let n = latest.result.drawNumber; n < drawNumber; n++) date = nextRegularDrawDate(date, false);
    return date;
  }

  /** Whether the pick for the draw after this one should be here by now. */
  private isLate(latest: StoredDraw, now: Date): boolean {
    return now.getTime() >= drawInstantUtc(latest.result.drawDate).getTime() + LATE_AFTER_HOURS * 3_600_000;
  }

  /** Where GitHub shows the runs that make the picks, and why one failed. */
  private runsUrl(): string {
    return `https://github.com/${this.d.config.workflow.replace('/.github/', '/actions/').replace(/@.*/, '')}`;
  }

  private async withNames({ main, outlook, sentAt, sentTo }: StoredPick) {
    const users = await Promise.all([...new Set(sentTo)].map((id) => this.d.users.findById(id)));
    return { main, outlook: outlook ?? null, sentAt, phones: sentTo.length, sentTo: users.flatMap((u) => (u ? [u.email] : [])) };
  }

  /** How each pick did, checked like any customer's ticket, and what playing them all would have come to. */
  private async results(picks: StoredPick[]): Promise<Pick<PicksDto, 'past' | 'total'>> {
    const [newest, oldest] = [picks[0], picks.at(-1)];
    if (!newest || !oldest) return { past: [], total: null };
    const draws = new Map((await this.d.draws.between(oldest.drawNumber, newest.drawNumber)).map((d) => [d.result.drawNumber, d]));
    const checked = picks.map((pick) => {
      const draw = draws.get(pick.drawNumber) ?? null;
      return { pick, draw, ...this.check(pick, draw) };
    });
    const played = checked.filter((c) => c.draw?.status === 'confirmed');
    const won = played.reduce((sum, c) => sum + (c.result?.totalLbp ?? 0), 0);
    return {
      past: checked.map(({ pick, verdict, result, display }) => ({
        drawNumber: pick.drawNumber,
        main: pick.main,
        level: pick.outlook?.level ?? null,
        matched: result?.lines[0]?.matchedMain.length ?? null,
        result: (verdict === 'won' && display.total) || VERDICT_BADGE_AR[verdict],
      })),
      total: played.length
        ? {
            draws: played.length,
            paid: formatLbp(played.reduce((sum, c) => sum + c.pick.priceLbp, 0)),
            won: played.every((c) => c.result?.totalKnown) ? formatLbp(won) : AMOUNT_UNKNOWN_AR,
          }
        : null,
    };
  }

  /** How many of an earlier pick's 6 numbers came out; null when that draw has no result here. */
  private async matchedBy(pick: StoredPick): Promise<number | null> {
    return this.check(pick, await this.d.draws.get(pick.drawNumber)).result?.lines[0]?.matchedMain.length ?? null;
  }

  private check({ drawNumber, main }: StoredPick, draw: StoredDraw | null) {
    return this.d.matching.check({ lines: [main], zeed: null, ticketVerified: true, drawNumber, drawDate: null, draw });
  }
}
