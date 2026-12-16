import type { Logger } from '../../core/logging';
import { PUSH_TITLE_AR } from '../../domain/display-ar';
import type { IPushSender, PushMessage } from '../../infrastructure/clients_interfaces/identity-push.interface';
import type {
  ISessionRepository,
  ITicketResultRepository,
} from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type {
  IActivityService,
  INotificationService,
  TicketNotification,
} from '../services_interfaces/api.services.interface';

export interface NotificationDeps {
  push: IPushSender;
  sessions: ISessionRepository;
  results: ITicketResultRepository;
  activity: IActivityService;
  logger: Logger;
}

export class NotificationService implements INotificationService {
  constructor(private readonly d: NotificationDeps) {}

  async notifyResults(items: TicketNotification[], now: Date): Promise<void> {
    if (items.length === 0) return;
    const nowIso = now.toISOString();
    const tokens = await this.d.sessions.pushTokensForUsers([...new Set(items.map((i) => i.userId))]);
    const tokensByUser = new Map<string, string[]>();
    for (const t of tokens) tokensByUser.set(t.userId, [...(tokensByUser.get(t.userId) ?? []), t.pushToken]);

    const messages: PushMessage[] = [];
    const itemOf: number[] = []; // message index → item index
    items.forEach((item, i) => {
      for (const to of tokensByUser.get(item.userId) ?? []) {
        messages.push({ to, title: PUSH_TITLE_AR, body: item.body, data: { ticketId: item.ticketId, drawNumber: item.drawNumber } });
        itemOf.push(i);
      }
    });
    const results = messages.length > 0 ? await this.d.push.send(messages) : [];

    for (const r of results.filter((r) => r.deviceGone)) await this.d.sessions.clearPushToken(r.to);

    for (const [i, item] of items.entries()) {
      const mine = results.filter((_, m) => itemOf[m] === i);
      if (mine.length === 0) {
        // No phone to notify (web user, or notifications off): they'll see it in the app.
        await this.d.results.markNotified(item.ticketId, item.drawNumber, item.verdict, nowIso);
      } else if (mine.some((r) => r.ok)) {
        await this.d.results.markNotified(item.ticketId, item.drawNumber, item.verdict, nowIso);
        await this.d.activity.record(item.userId, 'notified', { ticketId: item.ticketId, drawNumber: item.drawNumber, verdict: item.verdict }, now);
      } else {
        this.d.logger.warn('push failed', { ticketId: item.ticketId, errors: mine.map((r) => r.error) });
        await this.d.activity.record(
          item.userId,
          'notify_failed',
          { ticketId: item.ticketId, drawNumber: item.drawNumber, errors: mine.map((r) => r.error) },
          now,
        );
      }
    }
  }
}
