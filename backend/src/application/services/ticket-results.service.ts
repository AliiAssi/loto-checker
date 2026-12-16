import type { Logger } from '../../core/logging';
import { pushMessageAr, withdrawnPushAr } from '../../domain/display-ar';
import type { StoredDraw, StoredDrawStatus } from '../../infrastructure/models/draw.model';
import type { Ticket } from '../../infrastructure/models/ticket.model';
import type {
  ITicketRepository,
  ITicketResultRepository,
} from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type { IDrawPublishedHandler } from '../services_interfaces/draw-published-handler.interface';
import type {
  IActivityService,
  INotificationService,
  TicketNotification,
} from '../services_interfaces/api.services.interface';
import type { IMatchingService } from '../services_interfaces/matching.service.interface';

export interface TicketResultsDeps {
  tickets: ITicketRepository;
  results: ITicketResultRepository;
  matching: IMatchingService;
  notifications: INotificationService;
  activity: IActivityService;
  maxTicketsPerRun: number;
  maxDrawsPerTicket: number;
  logger: Logger;
}

const rangeOf = (t: Ticket, max: number): number[] => {
  if (t.drawFrom === null) return [];
  const to = Math.min(t.drawTo ?? t.drawFrom, t.drawFrom + max - 1);
  return Array.from({ length: to - t.drawFrom + 1 }, (_, i) => (t.drawFrom as number) + i);
};

/**
 * When a draw is stored: check every ticket waiting on it, save the results, and notify
 * the owners. A customer is notified again only when the verdict changes (e.g. "looks like
 * you won, not confirmed yet" → "you won").
 */
export class TicketResultsService implements IDrawPublishedHandler {
  constructor(private readonly d: TicketResultsDeps) {}

  async onDrawPublished(draw: StoredDraw, previousStatus: StoredDrawStatus | null, now: Date): Promise<void> {
    const drawNumber = draw.result.drawNumber;
    const tickets = await this.d.tickets.waitingForDraw(drawNumber, this.d.maxTicketsPerRun);
    if (tickets.length === 0) return;
    const existing = await this.d.results.forTickets(tickets.map((t) => t.id));
    const notifications: TicketNotification[] = [];
    const nowIso = now.toISOString();

    for (const ticket of tickets) {
      try {
        const out = this.d.matching.check({
          lines: ticket.lines,
          zeed: ticket.zeed,
          ticketVerified: true,
          drawNumber,
          drawDate: draw.result.drawDate,
          draw: { status: draw.status, result: draw.result },
        });
        if (!out.result) continue;
        const previous = existing.get(ticket.id) ?? [];
        const prev = previous.find((r) => r.drawNumber === drawNumber);
        await this.d.results.upsert({
          ticketId: ticket.id,
          drawNumber,
          drawStatus: draw.status,
          verdict: out.verdict,
          won: out.result.won,
          totalLbp: out.result.totalKnown ? out.result.totalLbp : null,
          totalKnown: out.result.totalKnown,
          result: out.result,
          checkedAt: nowIso,
          notifiedAt: prev?.notifiedAt ?? null,
          notifiedVerdict: prev?.notifiedVerdict ?? null,
        });

        // The ticket is done once every draw it covers has a confirmed result.
        const confirmed = new Set(previous.filter((r) => r.drawStatus === 'confirmed').map((r) => r.drawNumber));
        if (draw.status === 'confirmed') confirmed.add(drawNumber);
        if (rangeOf(ticket, this.d.maxDrawsPerTicket).every((n) => confirmed.has(n))) {
          await this.d.tickets.update({ ...ticket, status: 'checked', updatedAt: nowIso });
        }

        await this.d.activity.record(
          ticket.userId,
          'result',
          { ticketId: ticket.id, drawNumber, verdict: out.verdict, totalLbp: out.result.totalLbp, drawStatus: draw.status },
          now,
        );
        const body = pushMessageAr(out.verdict, drawNumber);
        if (body && prev?.notifiedVerdict !== out.verdict) {
          notifications.push({ userId: ticket.userId, ticketId: ticket.id, drawNumber, verdict: out.verdict, body });
        }
      } catch (err) {
        this.d.logger.error('checking a ticket failed', { ticketId: ticket.id, drawNumber, error: (err as Error).message });
      }
    }
    this.d.logger.info('tickets checked', { drawNumber, status: draw.status, previousStatus, tickets: tickets.length });
    await this.d.notifications.notifyResults(notifications, now);
  }

  async onDrawWithdrawn(drawNumber: number, now: Date): Promise<void> {
    const provisional = await this.d.results.provisionalForDraw(drawNumber);
    await this.d.results.deleteProvisionalForDraw(drawNumber);
    if (provisional.length === 0) return;
    await this.d.activity.record(null, 'draw_withdrawn', { drawNumber, provisionalResults: provisional.length }, now);

    // Anyone told "looks like you won" must hear that it's being re-checked.
    const notifications: TicketNotification[] = [];
    for (const r of provisional.filter((r) => r.notifiedVerdict === 'won_unconfirmed')) {
      const ticket = await this.d.tickets.get(r.ticketId);
      if (ticket) {
        notifications.push({ userId: ticket.userId, ticketId: ticket.id, drawNumber, verdict: 'waiting', body: withdrawnPushAr(drawNumber) });
      }
    }
    await this.d.notifications.notifyResults(notifications, now);
  }
}
