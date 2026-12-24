import type { Logger } from '../../core/logging';
import { pickPushAr } from '../../domain/display-ar';
import type { IPushSender } from '../../infrastructure/clients_interfaces/identity-push.interface';
import type { ISessionRepository, IUserRepository } from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type { IDrawRepository } from '../../infrastructure/repositories_interfaces/draw.repository.interface';
import { ValidationError } from '../exceptions';
import type { IActivityService, IPickService, NextDrawPick } from '../services_interfaces/api.services.interface';

export interface PickDeps {
  push: IPushSender;
  draws: IDrawRepository;
  users: IUserRepository;
  sessions: ISessionRepository;
  activity: IActivityService;
  adminEmails: string[];
  logger: Logger;
}

/** Sends the predictor's numbers to the admins only: customers must not take them for a forecast. */
export class PickService implements IPickService {
  constructor(private readonly d: PickDeps) {}

  async notify(pick: NextDrawPick, now: Date): Promise<{ sent: number; alreadySent: boolean }> {
    const [latest] = await this.d.activity.list({ limit: 1, type: 'pick_sent' });
    const last = latest?.payload as NextDrawPick | undefined;
    if (last && last.drawNumber >= pick.drawNumber) return { sent: 0, alreadySent: true };
    if (await this.d.draws.get(pick.drawNumber)) throw new ValidationError(`draw ${pick.drawNumber} was already held`);

    const users = await Promise.all(this.d.adminEmails.map((email) => this.d.users.findByEmail(email)));
    // The role, not just the email: a password account can hold an admin's email without being an admin.
    const admins = users.flatMap((u) => (u?.role === 'admin' ? [u.id] : []));
    const phones = await this.d.sessions.pushTokensForUsers(admins);
    if (phones.length === 0) return { sent: 0, alreadySent: false };

    const text = pickPushAr(pick, last ? await this.matched(last) : null);
    const results = await this.d.push.send(
      phones.map((p) => ({ to: p.pushToken, ...text, data: { drawNumber: pick.drawNumber } })),
    );
    for (const r of results.filter((r) => r.deviceGone)) await this.d.sessions.clearPushToken(r.to);
    const sent = results.filter((r) => r.ok).length;
    if (sent > 0) await this.d.activity.record(null, 'pick_sent', { ...pick, phones: sent }, now);
    else this.d.logger.warn('pick push failed', { drawNumber: pick.drawNumber, errors: results.map((r) => r.error) });
    return { sent, alreadySent: false };
  }

  /** How many of an earlier pick's 6 numbers came out; null when that draw has no result here. */
  private async matched(pick: NextDrawPick): Promise<number | null> {
    const draw = await this.d.draws.get(pick.drawNumber);
    return draw && pick.main.filter((n) => draw.result.numbers.main.includes(n)).length;
  }
}
