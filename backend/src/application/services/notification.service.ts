import type { Logger } from '../../core/logging';
import { PUSH_TITLE_AR } from '../../domain/display-ar';
import type { IPushSender, PushSendResult } from '../../infrastructure/clients_interfaces/identity-push.interface';
import type { ISessionRepository } from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type {
  IActivityService,
  INotificationService,
  TicketNotification,
} from '../services_interfaces/api.services.interface';

export interface NotificationDeps {
  push: IPushSender;
  sessions: ISessionRepository;
  activity: IActivityService;
  logger: Logger;
}

export class NotificationService implements INotificationService {
  constructor(private readonly d: NotificationDeps) {}

  async phonesOf(userIds: string[]): Promise<Map<string, string[]>> {
    const phones = new Map<string, string[]>();
    for (const { userId, pushToken } of await this.d.sessions.pushTokensForUsers([...new Set(userIds)])) {
      phones.set(userId, [...(phones.get(userId) ?? []), pushToken]);
    }
    return phones;
  }

  async send(items: TicketNotification[], phones: Map<string, string[]>, now: Date): Promise<TicketNotification[]> {
    // No phone to notify (web user, or notifications off): they'll see it in the app.
    const addressed = items.flatMap((item) => (phones.get(item.userId) ?? []).map((to) => ({ item, to })));
    if (addressed.length === 0) return [];
    const answers = await this.d.push.send(
      addressed.map(({ item, to }) => ({
        to,
        title: PUSH_TITLE_AR,
        body: item.body,
        data: { ticketId: item.ticketId, drawNumber: item.drawNumber },
      })),
    );
    await this.d.sessions.clearPushTokens(answers.filter((a) => a.deviceGone).map((a) => a.to));

    const answersFor = new Map<TicketNotification, PushSendResult[]>();
    answers.forEach((answer, i) => {
      const { item } = addressed[i] as (typeof addressed)[number];
      answersFor.set(item, [...(answersFor.get(item) ?? []), answer]);
    });
    const refused: TicketNotification[] = [];
    const activity = [...answersFor].map(([item, mine]) => {
      const { userId, ticketId, drawNumber, verdict } = item;
      if (mine.some((a) => a.ok)) {
        return { userId, type: 'notified' as const, payload: { ticketId, drawNumber, verdict } };
      }
      const errors = mine.map((a) => a.error);
      this.d.logger.warn('push failed', { ticketId, errors });
      refused.push(item);
      return { userId, type: 'notify_failed' as const, payload: { ticketId, drawNumber, errors } };
    });
    await this.d.activity.recordMany(activity, now);
    return refused;
  }
}
