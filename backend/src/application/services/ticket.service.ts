import type { AppConfig } from '../../core/config';
import type { Logger } from '../../core/logging';
import {
  AMOUNT_UNKNOWN_AR,
  TICKET_STATUS_LABEL_AR,
  VERDICT_BADGE_AR,
  drawDayAr,
  drawTitleAr,
  formatLbp,
} from '../../domain/display-ar';
import { type IssueCode, type TicketFields, validateTicket } from '../../domain/validate';
import { TICKET_PROMPT_VERSION } from '../../infrastructure/clients/vision/prompt';
import type { Ticket } from '../../infrastructure/models/ticket.model';
import type { User } from '../../infrastructure/models/user.model';
import type {
  ITicketRepository,
  ITicketResultRepository,
} from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type {
  IDrawCalendarRepository,
  IDrawRepository,
} from '../../infrastructure/repositories_interfaces/draw.repository.interface';
import type {
  ConfirmTicketInput,
  TicketDetailDto,
  TicketDrawView,
  TicketSummaryDto,
} from '../dto/api.dto';
import type { ScanReadingResult } from '../dto/ticket-reading.dto';
import { AppError, NotFoundError } from '../exceptions';
import type { IActivityService, ITicketService } from '../services_interfaces/api.services.interface';
import type { IMatchingService } from '../services_interfaces/matching.service.interface';
import { loadDrawCalendar } from './draw-calendar.loader';
import { type DrawOutcome, ticketHeadline } from './ticket-headline';

/** Problems a customer's confirmation can't override; date/flag warnings give way to what they confirmed. */
const HARD_ISSUES: readonly IssueCode[] = [
  'no_lines',
  'not_integer',
  'out_of_range',
  'duplicate_number',
  'line_too_short',
  'line_too_long',
  'zeed_format',
  'missing',
  'draw_range_invalid',
  'draw_out_of_window',
];

export interface TicketServiceDeps {
  tickets: ITicketRepository;
  results: ITicketResultRepository;
  draws: IDrawRepository;
  calendar: IDrawCalendarRepository;
  matching: IMatchingService;
  activity: IActivityService;
  config: AppConfig;
  logger: Logger;
}

function drawRange(t: Pick<Ticket, 'drawFrom' | 'drawTo'>, max: number): number[] {
  if (t.drawFrom === null) return [];
  const to = Math.min(t.drawTo ?? t.drawFrom, t.drawFrom + max - 1);
  return Array.from({ length: Math.max(0, to - t.drawFrom + 1) }, (_, i) => (t.drawFrom as number) + i);
}

export class TicketService implements ITicketService {
  constructor(private readonly d: TicketServiceDeps) {}

  async createFromReading(
    user: User,
    scan: Extract<ScanReadingResult, { kind: 'reading' }>,
    now: Date,
  ): Promise<TicketDetailDto> {
    const r = scan.reading;
    const nowIso = now.toISOString();
    const ticket: Ticket = {
      id: crypto.randomUUID(),
      userId: user.id,
      status: scan.agreed ? 'waiting_draw' : 'needs_confirm',
      verified: scan.agreed,
      drawFrom: r.drawNumber,
      drawTo: r.drawRange?.to ?? r.drawNumber,
      drawDate: r.drawDate,
      saleDate: r.saleDate,
      zeed: r.zeed,
      salesPoint: r.salesPoint,
      serial: r.serial,
      flags: r.flags,
      lines: r.lines,
      uncertainFields: scan.uncertainFields,
      extraction: {
        reading: r,
        issues: scan.issues,
        attempts: scan.attempts,
        readingsUsed: scan.readingsUsed,
        prompt: TICKET_PROMPT_VERSION,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await this.d.tickets.create(ticket);
    const evaluated = ticket.verified ? await this.evaluate(ticket, now) : ticket;
    return this.detail(evaluated);
  }

  async confirm(user: User, ticketId: string, input: ConfirmTicketInput, now: Date): Promise<TicketDetailDto> {
    const ticket = await this.d.tickets.getForUser(ticketId, user.id);
    if (!ticket) throw new NotFoundError('Ticket not found');

    const sameDraw = input.drawNumber === ticket.drawFrom;
    const oldRange =
      ticket.drawFrom !== null && ticket.drawTo !== null && ticket.drawTo > ticket.drawFrom
        ? { from: ticket.drawFrom, to: ticket.drawTo }
        : null;
    const range = input.drawRange !== undefined ? input.drawRange : sameDraw ? oldRange : null;
    const fields: TicketFields = {
      drawNumber: input.drawNumber,
      salesPoint: input.salesPoint !== undefined ? input.salesPoint : ticket.salesPoint,
      drawDate: input.drawDate !== undefined ? input.drawDate : sameDraw ? ticket.drawDate : null,
      saleDate: ticket.saleDate,
      drawRange: range,
      lines: input.lines.map((l) => [...l].sort((a, b) => a - b)),
      zeed: input.zeed,
      flags: ticket.flags,
    };
    const calendar = await loadDrawCalendar(this.d.calendar, this.d.draws, this.d.logger);
    const issues = validateTicket(fields, { calendar, ...this.d.config.validation });
    const hard = issues.filter((i) => HARD_ISSUES.includes(i.code));
    if (hard.length > 0) {
      throw new AppError('invalid_numbers', 'Some numbers are not valid', 422, hard, 'في أرقام مش صحيحة، صحّحها وجرّب مرة تانية.');
    }

    const updated: Ticket = {
      ...ticket,
      drawFrom: fields.drawNumber,
      drawTo: range?.to ?? fields.drawNumber,
      drawDate: fields.drawDate,
      salesPoint: fields.salesPoint,
      lines: fields.lines,
      zeed: fields.zeed,
      verified: true,
      status: 'waiting_draw',
      uncertainFields: [],
      updatedAt: now.toISOString(),
    };
    await this.d.tickets.update(updated);
    await this.d.results.deleteForTicket(ticket.id);
    await this.d.activity.record(
      user.id,
      'confirm',
      {
        ticketId: ticket.id,
        changed: {
          drawNumber: ticket.drawFrom !== updated.drawFrom,
          lines: JSON.stringify(ticket.lines) !== JSON.stringify(updated.lines),
          zeed: ticket.zeed !== updated.zeed,
        },
        warnings: issues.map((i) => i.code),
      },
      now,
    );
    return this.detail(await this.evaluate(updated, now));
  }

  async get(user: User, ticketId: string): Promise<TicketDetailDto> {
    const ticket = await this.d.tickets.getForUser(ticketId, user.id);
    if (!ticket) throw new NotFoundError('Ticket not found');
    return this.detail(ticket);
  }

  async list(user: User, limit: number, before?: string): Promise<TicketSummaryDto[]> {
    const tickets = await this.d.tickets.listForUser(user.id, limit, before);
    const results = await this.d.results.forTickets(tickets.map((t) => t.id));
    return tickets.map((t) => this.summary(t, results.get(t.id) ?? []));
  }

  async delete(user: User, ticketId: string): Promise<void> {
    const ticket = await this.d.tickets.getForUser(ticketId, user.id);
    if (!ticket) throw new NotFoundError('Ticket not found');
    await this.d.tickets.delete(ticket.id);
  }

  /**
   * Check a verified ticket against every published draw in its range. The customer sees
   * these results on screen right away, so they're marked as already told (no push later
   * unless the verdict changes, e.g. when a single-source result gets confirmed).
   */
  private async evaluate(ticket: Ticket, now: Date): Promise<Ticket> {
    if (!ticket.verified) return ticket;
    const nowIso = now.toISOString();
    let allConfirmed = true;
    const range = drawRange(ticket, this.d.config.validation.maxDrawsPerTicket);
    for (const drawNumber of range) {
      const stored = await this.d.draws.get(drawNumber);
      if (!stored) {
        allConfirmed = false;
        continue;
      }
      const out = this.d.matching.check({
        lines: ticket.lines,
        zeed: ticket.zeed,
        ticketVerified: true,
        drawNumber,
        drawDate: stored.result.drawDate,
        draw: { status: stored.status, result: stored.result },
      });
      if (!out.result) continue;
      await this.d.results.upsert({
        ticketId: ticket.id,
        drawNumber,
        drawStatus: stored.status,
        verdict: out.verdict,
        won: out.result.won,
        totalLbp: out.result.totalKnown ? out.result.totalLbp : null,
        totalKnown: out.result.totalKnown,
        result: out.result,
        checkedAt: nowIso,
        notifiedAt: null,
        notifiedVerdict: null,
      });
      await this.d.results.markNotified(ticket.id, drawNumber, out.verdict, nowIso);
      await this.d.activity.record(
        ticket.userId,
        'result',
        { ticketId: ticket.id, drawNumber, verdict: out.verdict, totalLbp: out.result.totalLbp, atScan: true },
        now,
      );
      if (stored.status !== 'confirmed') allConfirmed = false;
    }
    const status = range.length > 0 && allConfirmed ? 'checked' : 'waiting_draw';
    if (status === ticket.status) return ticket;
    const updated = { ...ticket, status, updatedAt: nowIso } as Ticket;
    await this.d.tickets.update(updated);
    return updated;
  }

  private summary(
    t: Ticket,
    results: DrawOutcome[],
    dateOf: (drawNumber: number) => string | null = (n) => (n === t.drawFrom ? t.drawDate : null),
  ): TicketSummaryDto {
    const range = drawRange(t, this.d.config.validation.maxDrawsPerTicket);
    const onlyDate = range.length === 1 && t.drawFrom !== null ? dateOf(t.drawFrom) : null;
    const headline = results.find((r) => r.won) ?? results.at(-1);
    return {
      id: t.id,
      status: t.status,
      statusLabel: TICKET_STATUS_LABEL_AR[t.status],
      verified: t.verified,
      drawFrom: t.drawFrom,
      drawTo: t.drawTo,
      drawDate: t.drawDate,
      lines: t.lines,
      zeed: t.zeed,
      createdAt: t.createdAt,
      outcome: headline
        ? {
            drawNumber: headline.drawNumber,
            verdict: headline.verdict,
            label: VERDICT_BADGE_AR[headline.verdict],
            total: headline.won
              ? headline.totalKnown && headline.totalLbp !== null
                ? formatLbp(headline.totalLbp)
                : AMOUNT_UNKNOWN_AR
              : null,
          }
        : null,
      headline: ticketHeadline({ verified: t.verified, draws: range, results, dateOf, usdRate: this.d.config.usdRate }),
      drawTitle: drawTitleAr(range[0] ?? null, range.at(-1) ?? null),
      drawDay: onlyDate ? drawDayAr(onlyDate) : null,
    };
  }

  /**
   * The full ticket screen, rebuilt from the stored draws: wording fixes and corrected prizes
   * reach old tickets too, and the headline always agrees with the draws below it.
   */
  private async detail(ticket: Ticket): Promise<TicketDetailDto> {
    const results: DrawOutcome[] = [];
    const draws: TicketDrawView[] = [];
    if (ticket.status === 'needs_confirm') {
      const out = this.d.matching.check({
        lines: ticket.lines,
        zeed: ticket.zeed,
        ticketVerified: false,
        drawNumber: ticket.drawFrom ?? 0,
        drawDate: ticket.drawDate,
        draw: null,
      });
      draws.push({
        drawNumber: ticket.drawFrom ?? 0,
        drawDate: ticket.drawDate,
        drawDay: ticket.drawDate ? drawDayAr(ticket.drawDate) : null,
        label: VERDICT_BADGE_AR[out.verdict],
        verdict: out.verdict,
        display: out.display,
      });
    } else {
      const calendar = await loadDrawCalendar(this.d.calendar, this.d.draws, this.d.logger);
      for (const drawNumber of drawRange(ticket, this.d.config.validation.maxDrawsPerTicket)) {
        const stored = await this.d.draws.get(drawNumber);
        const drawDate =
          stored?.result.drawDate ?? calendar.expectedDate(drawNumber)?.date ?? (drawNumber === ticket.drawFrom ? ticket.drawDate : null);
        const out = this.d.matching.check({
          lines: ticket.lines,
          zeed: ticket.zeed,
          ticketVerified: true,
          drawNumber,
          drawDate,
          draw: stored ? { status: stored.status, result: stored.result } : null,
        });
        if (out.result) {
          const { won, totalLbp, totalKnown } = out.result;
          results.push({ drawNumber, verdict: out.verdict, won, totalLbp: totalKnown ? totalLbp : null, totalKnown });
        }
        draws.push({
          drawNumber,
          drawDate,
          drawDay: drawDate ? drawDayAr(drawDate) : null,
          label: VERDICT_BADGE_AR[out.verdict],
          verdict: out.verdict,
          display: out.display,
        });
      }
    }
    return {
      ...this.summary(ticket, results, (n) => draws.find((d) => d.drawNumber === n)?.drawDate ?? null),
      salesPoint: ticket.salesPoint,
      saleDate: ticket.saleDate,
      flags: ticket.flags,
      uncertainFields: ticket.uncertainFields,
      draws,
    };
  }
}
