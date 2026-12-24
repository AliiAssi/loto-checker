import type { Logger } from '../../core/logging';
import { pushMessageAr, withdrawnPushAr } from '../../domain/display-ar';
import type { StoredDraw, StoredDrawStatus } from '../../infrastructure/models/draw.model';
import type { TicketResult, UncheckedTicket } from '../../infrastructure/models/ticket.model';
import type {
  ITicketRepository,
  ITicketResultRepository,
} from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type { IDrawPublishedHandler, RunUsage } from '../services_interfaces/draw-published-handler.interface';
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
  logger: Logger;
}

/** One push request takes 100 messages, so there's room for two phones per ticket. */
const BATCH_SIZE = 50;

interface CheckedTicket {
  ticket: UncheckedTicket;
  result: TicketResult;
  /** null: nothing to say yet, or the owner already knows. */
  notification: TicketNotification | null;
}

/**
 * When a draw is stored: check every ticket waiting on it, save the results, and notify
 * the owners. A customer is notified again only when the verdict changes (e.g. "looks like
 * you won, not confirmed yet" → "you won").
 *
 * Tickets go in batches, each saved and notified before the next one is read. If a run stops
 * halfway (its limit, an error), the tickets it didn't get to are still unchecked, and the next
 * run goes on with those.
 */
export class TicketResultsService implements IDrawPublishedHandler {
  constructor(private readonly d: TicketResultsDeps) {}

  async onDrawPublished(
    draw: StoredDraw,
    previousStatus: StoredDrawStatus | null,
    now: Date,
    run: RunUsage = { ticketBatches: 0 },
  ): Promise<void> {
    const drawNumber = draw.result.drawNumber;
    const batchSize = Math.min(BATCH_SIZE, this.d.maxTicketsPerRun);
    const maxBatches = Math.floor(this.d.maxTicketsPerRun / batchSize);
    let checked = 0;
    let last: UncheckedTicket | undefined;
    while (run.ticketBatches < maxBatches) {
      const tickets = await this.d.tickets.uncheckedForDraw(drawNumber, batchSize, last);
      if (tickets.length === 0) break;
      run.ticketBatches++;
      checked += await this.checkBatch(draw, tickets, now);
      last = tickets.at(-1);
    }
    if (checked > 0) {
      this.d.logger.info('tickets checked', { drawNumber, status: draw.status, previousStatus, tickets: checked });
    }
  }

  /** Returns how many of the tickets got a result. */
  private async checkBatch(draw: StoredDraw, tickets: UncheckedTicket[], now: Date): Promise<number> {
    const checked = tickets.flatMap((ticket) => this.check(draw, ticket, now) ?? []);
    const phones = await this.d.notifications.phonesOf(checked.flatMap((c) => c.notification?.userId ?? []));

    // Saved as told before the push goes out: whatever happens next, no later run sends it again.
    const saved = new Set(await this.d.results.saveChecked(draw, checked));
    const done = checked.filter((c) => saved.has(c.ticket.id));
    const [refused] = await Promise.all([
      this.d.notifications.send(done.flatMap((c) => c.notification ?? []), phones, now),
      this.d.activity.recordMany(
        done.map(({ ticket, result: { drawNumber, verdict, drawStatus, result } }) => ({
          userId: ticket.userId,
          type: 'result',
          payload: { ticketId: ticket.id, drawNumber, verdict, totalLbp: result.totalLbp, drawStatus },
        })),
        now,
      ),
    ]);
    // Refused by every phone: back to what the owner knew before.
    await this.d.results.updateNotified(
      done
        .filter((c) => c.notification && refused.includes(c.notification))
        .map(({ ticket: { notifiedAt, notifiedVerdict }, result }) => ({ ...result, notifiedAt, notifiedVerdict })),
    );
    return done.length;
  }

  /** null when this ticket can't be checked: it must not hold up the others. */
  private check(draw: StoredDraw, ticket: UncheckedTicket, now: Date): CheckedTicket | null {
    const { drawNumber, drawDate } = draw.result;
    try {
      const { verdict, result } = this.d.matching.check({
        lines: ticket.lines,
        zeed: ticket.zeed,
        ticketVerified: true,
        drawNumber,
        drawDate,
        draw: { status: draw.status, result: draw.result },
      });
      if (!result) return null;
      const body = ticket.notifiedVerdict === verdict ? null : pushMessageAr(verdict, drawNumber);
      return {
        ticket,
        result: {
          ticketId: ticket.id,
          drawNumber,
          drawStatus: draw.status,
          verdict,
          won: result.won,
          totalLbp: result.totalKnown ? result.totalLbp : null,
          totalKnown: result.totalKnown,
          result,
          checkedAt: now.toISOString(),
          notifiedAt: body ? now.toISOString() : ticket.notifiedAt,
          notifiedVerdict: body ? verdict : ticket.notifiedVerdict,
        },
        notification: body ? { userId: ticket.userId, ticketId: ticket.id, drawNumber, verdict, body } : null,
      };
    } catch (err) {
      this.d.logger.error('checking a ticket failed', { ticketId: ticket.id, drawNumber, error: (err as Error).message });
      return null;
    }
  }

  async onDrawWithdrawn(drawNumber: number, now: Date): Promise<void> {
    const provisional = await this.d.results.provisionalForDraw(drawNumber);
    await this.d.results.deleteProvisionalForDraw(drawNumber);
    if (provisional.length === 0) return;
    await this.d.activity.record(null, 'draw_withdrawn', { drawNumber, provisionalResults: provisional.length }, now);

    // Anyone told "looks like you won" must hear that it's being re-checked.
    const notifications = provisional
      .filter((r) => r.notifiedVerdict === 'won_unconfirmed')
      .map(({ userId, ticketId }): TicketNotification => ({
        userId,
        ticketId,
        drawNumber,
        verdict: 'waiting',
        body: withdrawnPushAr(drawNumber),
      }));
    const phones = await this.d.notifications.phonesOf(notifications.map((n) => n.userId));
    await this.d.notifications.send(notifications, phones, now);
  }
}
