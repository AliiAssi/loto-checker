import type { ResultsConfig } from '../../core/config';
import type { Logger } from '../../core/logging';
import { type DrawCalendar, drawInstantUtc, toBeirutLocal } from '../../domain/schedule';
import type { IDrawsIndexSource } from '../../infrastructure/clients_interfaces/results-source.interface';
import type {
  IDrawCalendarRepository,
  IDrawCheckRepository,
  IDrawRepository,
} from '../../infrastructure/repositories_interfaces/draw.repository.interface';
import { loadDrawCalendar } from './draw-calendar.loader';
import { requestedDraws } from './requested-draws';
import type { IDrawIngestService, IngestOutcome } from '../services_interfaces/draw-ingest.service.interface';
import type { IDrawPublishedHandler, RunUsage } from '../services_interfaces/draw-published-handler.interface';
import type {
  IResultsPollingService,
  MaintenanceReport,
  PollReport,
} from '../services_interfaces/results-polling.service.interface';

export interface ResultsPollingDeps {
  ingest: IDrawIngestService;
  draws: IDrawRepository;
  calendar: IDrawCalendarRepository;
  checks: IDrawCheckRepository;
  index: IDrawsIndexSource;
  onPublished: IDrawPublishedHandler;
  config: ResultsConfig;
  logger: Logger;
  /** Waits between draws when fetching several (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
}

const DAY_MS = 86_400_000;
const MAX_DRAWS_TO_FINISH = 10; // each takes at least one of the run's ticket batches
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Decides which draws to check, and when. Holidays move or skip draws (2026 had Tuesday
 * draws and an 11-day gap), so instead of polling only on Mondays and Thursdays, every run
 * checks "the next draw" once its predicted time has passed, and keeps checking each
 * evening until it appears.
 */
export class ResultsPollingService implements IResultsPollingService {
  constructor(private readonly d: ResultsPollingDeps) {}

  /**
   * Check draws one after another, pausing between them so loto-libanais.com doesn't throttle us.
   * Then check the tickets of stored draws that an earlier run left: too many for it, or it failed.
   */
  private async ingestAll(drawNumbers: number[], now: Date, calendar: DrawCalendar): Promise<IngestOutcome[]> {
    const sleep = this.d.sleep ?? realSleep;
    const run: RunUsage = { ticketBatches: 0 };
    const outcomes: IngestOutcome[] = [];
    for (const [i, drawNumber] of drawNumbers.entries()) {
      if (i > 0 && this.d.config.pacingMs > 0) await sleep(this.d.config.pacingMs);
      outcomes.push(await this.d.ingest.ingest(drawNumber, { now, calendar, run }));
    }
    for (const draw of await this.d.draws.withUncheckedTickets(MAX_DRAWS_TO_FINISH)) {
      await this.d.onPublished.onDrawPublished(draw, draw.status, now, run);
    }
    return outcomes;
  }

  async poll(now: Date): Promise<PollReport> {
    let calendar = await this.loadCalendar();
    if (calendar.size === 0) {
      await this.refreshCalendar(now);
      calendar = await this.loadCalendar();
    }
    const targets = await this.dueDraws(now, calendar);
    const outcomes = await this.ingestAll(targets.slice(0, this.d.config.pollMaxDrawsPerRun), now, calendar);
    return { checkedAt: now.toISOString(), targets, outcomes };
  }

  async maintain(now: Date): Promise<MaintenanceReport> {
    const calendarEntries = await this.refreshCalendar(now);
    const calendar = await this.loadCalendar();
    const perRun = this.d.config.maintenanceBackfillPerRun;
    const todo: number[] = [];
    const latest = calendar.latest();
    if (latest) {
      // Missing draws, newest first.
      const from = latest.number - this.d.config.maintenanceBackfillWindow + 1;
      const stored = new Set(await this.d.draws.numbersBetween(from, latest.number));
      for (let n = latest.number; n >= from && todo.length < perRun; n--) {
        if (!stored.has(n) && calendar.dateOf(n)) todo.push(n);
      }
    }
    // Then unconfirmed draws, oldest first (the evening poll already re-checks the newest ones).
    for (const draw of await this.d.draws.listByStatus('single_source', perRun, 'oldest')) {
      if (todo.length >= perRun * 2) break;
      if (!todo.includes(draw.result.drawNumber)) todo.push(draw.result.drawNumber);
    }
    const backfilled = await this.ingestAll(todo, now, calendar);
    const cutoff = new Date(now.getTime() - this.d.config.drawChecksKeepDays * DAY_MS).toISOString();
    const prunedChecks = await this.d.checks.prune(cutoff);
    return { checkedAt: now.toISOString(), calendarEntries, backfilled, prunedChecks };
  }

  async backfill(from: number, to: number, now: Date): Promise<IngestOutcome[]> {
    const range = requestedDraws(from, to, this.d.config.backfillMaxPerRequest);
    let calendar = await this.loadCalendar();
    if (range.some((n) => !calendar.dateOf(n))) {
      await this.refreshCalendar(now, true);
      calendar = await this.loadCalendar();
    }
    return this.ingestAll(range, now, calendar);
  }

  async refreshCalendar(now: Date, includePreviousYear = false): Promise<number> {
    const local = toBeirutLocal(now);
    const year = Number(local.date.slice(0, 4));
    const years = includePreviousYear || local.date.slice(5, 7) === '01' ? [year - 1, year] : [year];
    let total = 0;
    for (const y of years) {
      try {
        const entries = await this.d.index.fetchYear(y);
        await this.d.calendar.upsertMany(entries, now.toISOString());
        total += entries.length;
      } catch (err) {
        this.d.logger.warn('draws index refresh failed', { year: y, error: (err as Error).message });
      }
    }
    return total;
  }

  /** Draws worth checking now: unconfirmed ones, recent ones the index lists but we lack, and the next one once due. */
  private async dueDraws(now: Date, calendar: DrawCalendar): Promise<number[]> {
    const latestStored = (await this.d.draws.latest())?.result.drawNumber ?? null;
    const latestIndexed = calendar.latest()?.number ?? null;
    if (latestStored === null && latestIndexed === null) {
      this.d.logger.warn('no draws known yet: run a backfill or wait for the nightly job');
      return [];
    }
    const targets = new Set<number>();
    for (const draw of await this.d.draws.listByStatus('single_source', 3)) targets.add(draw.result.drawNumber);

    if (latestIndexed !== null) {
      const start = latestStored === null ? latestIndexed : latestStored + 1;
      for (let n = Math.max(start, latestIndexed - 1); n <= latestIndexed; n++) targets.add(n);
    }

    const next = Math.max(latestStored ?? 0, latestIndexed ?? 0) + 1;
    const expected = calendar.expectedDate(next);
    if (expected && now.getTime() >= drawInstantUtc(expected.date).getTime()) targets.add(next);
    return [...targets].sort((a, b) => a - b);
  }

  private loadCalendar(): Promise<DrawCalendar> {
    return loadDrawCalendar(this.d.calendar, this.d.draws, this.d.logger);
  }
}
