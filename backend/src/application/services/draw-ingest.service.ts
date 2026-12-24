import type { Logger } from '../../core/logging';
import type { ExpectedDraw } from '../../domain/schedule';
import { drawInstantUtc } from '../../domain/schedule';
import type { DrawResult, SmallZeedPrizes } from '../../domain/types';
import { PRIZE_TIERS } from '../../enums/prize-tier';
import type { DrawCheckOutcome } from '../../enums/draw-check-outcome';
import type { DrawStatus } from '../../enums/draw-status';
import type {
  IResultsSource,
  ISmallZeedPrizesSource,
  ITieBreakerSource,
  IZeedDividendsSource,
  SourceDraw,
  SourceResult,
} from '../../infrastructure/clients_interfaces/results-source.interface';
import type { SourceSummary, StoredDraw, StoredDrawStatus } from '../../infrastructure/models/draw.model';
import type {
  IDrawCheckRepository,
  IDrawRepository,
} from '../../infrastructure/repositories_interfaces/draw.repository.interface';
import type { IDrawPublishedHandler, RunUsage } from '../services_interfaces/draw-published-handler.interface';
import type {
  IDrawIngestService,
  IngestOptions,
  IngestOutcome,
} from '../services_interfaces/draw-ingest.service.interface';

export interface DrawIngestDeps {
  primary: IResultsSource;
  secondary: IResultsSource;
  tieBreaker: ITieBreakerSource;
  zeedDividends: IZeedDividendsSource;
  smallZeedPrizes: ISmallZeedPrizesSource;
  draws: IDrawRepository;
  checks: IDrawCheckRepository;
  onPublished: IDrawPublishedHandler;
  singleSourceAfterHours: number;
  logger: Logger;
}

type Usable =
  | { draw: SourceDraw; summary: SourceSummary }
  | { draw: null; summary: SourceSummary };

type Comparison = { kind: 'agree' } | { kind: 'incomplete' } | { kind: 'conflict'; fields: string[] };

const sameList = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((n, i) => n === b[i]);

const sameBalls = (a: { main: readonly number[]; bonus: number }, b: { main: readonly number[]; bonus: number }) =>
  sameList([...a.main].sort((x, y) => x - y), [...b.main].sort((x, y) => x - y)) && a.bonus === b.bonus;

export function compareSources(a: SourceDraw, b: SourceDraw): Comparison {
  const fields: string[] = [];
  if (!sameList(a.main, b.main)) fields.push('main');
  if (a.bonus !== b.bonus) fields.push('bonus');
  if (a.zeed !== null && b.zeed !== null && a.zeed !== b.zeed) fields.push('zeed');
  if (a.drawDate !== null && b.drawDate !== null && a.drawDate !== b.drawDate) fields.push('draw_date');
  if (fields.length > 0) return { kind: 'conflict', fields };
  if (a.zeed === null || b.zeed === null) return { kind: 'incomplete' };
  return { kind: 'agree' };
}

/** Tiers whose per-winner amount or winner count differ between the two sites (logged, not blocking). */
function prizeDifferences(a: SourceDraw, b: SourceDraw): string[] {
  if (!a.lotoPrizes || !b.lotoPrizes) return [];
  return PRIZE_TIERS.filter(
    (t) =>
      a.lotoPrizes?.[t].amountLbp !== b.lotoPrizes?.[t].amountLbp ||
      a.lotoPrizes?.[t].winners !== b.lotoPrizes?.[t].winners,
  );
}

/**
 * The cross-check policy:
 * - both sites agree on the 6 numbers, the bonus and Zeed → stored as `confirmed`;
 * - only one site has it ~12 hours after the draw → stored as `single_source` ("not confirmed yet");
 * - the sites disagree → never stored or notified; logged (with the tie-breaker's view) and retried.
 * Confirmed draws never change, so they are never fetched again.
 */
export class DrawIngestService implements IDrawIngestService {
  constructor(private readonly d: DrawIngestDeps) {}

  async ingest(drawNumber: number, { now, calendar, run }: IngestOptions): Promise<IngestOutcome> {
    const existing = await this.d.draws.get(drawNumber);
    if (existing?.status === 'confirmed') {
      return { drawNumber, outcome: 'already_confirmed', status: 'confirmed' };
    }

    const expected = calendar.expectedDate(drawNumber);
    const [primaryResult, secondaryResult, previous] = await Promise.all([
      this.d.primary.fetchDraw(drawNumber),
      this.d.secondary.fetchDraw(drawNumber),
      this.d.draws.get(drawNumber - 1),
    ]);
    const primary = this.usable(this.d.primary.name, primaryResult, expected, previous);
    const secondary = this.usable(this.d.secondary.name, secondaryResult, expected, previous);
    const detail: Record<string, unknown> = {
      expectedDate: expected?.date ?? null,
      sources: [primary.summary, secondary.summary],
    };
    const currentStatus: DrawStatus = existing?.status ?? 'pending';

    if (primary.draw && secondary.draw) {
      const comparison = compareSources(primary.draw, secondary.draw);
      if (comparison.kind === 'conflict') {
        return this.conflict(drawNumber, primary.draw, secondary.draw, comparison.fields, existing, detail, now, expected);
      }
      if (comparison.kind === 'agree') {
        const differences = prizeDifferences(primary.draw, secondary.draw);
        if (differences.length > 0) {
          detail.prizeDifferences = differences;
          this.d.logger.warn('results sites list different prizes; using lebanon-lotto.com', { drawNumber, differences });
        }
        return this.store(drawNumber, primary.draw, secondary.draw, 'confirmed', existing, detail, now, run);
      }
      // 'incomplete': one site doesn't have Zeed yet. Treat it like a single source for now.
    }

    const single = [primary.draw, secondary.draw].find((d): d is SourceDraw => d !== null && d.zeed !== null);
    if (!single) {
      const bothBroken = primary.summary.status === 'invalid' && secondary.summary.status === 'invalid';
      return this.record(drawNumber, bothBroken ? 'source_error' : 'unpublished', currentStatus, detail, now);
    }

    const drawDate = single.drawDate ?? expected?.date ?? null;
    const readyAt = drawDate
      ? drawInstantUtc(drawDate).getTime() + this.d.singleSourceAfterHours * 3_600_000
      : Number.POSITIVE_INFINITY;
    if (now.getTime() < readyAt) {
      return this.record(drawNumber, 'waiting_second_source', currentStatus, detail, now);
    }
    if (existing?.status === 'single_source' && sameBalls(existing.result.numbers, single)) {
      return this.record(drawNumber, 'single_source', 'single_source', detail, now);
    }
    const other = single === primary.draw ? secondary.draw : primary.draw;
    return this.store(drawNumber, single, other, 'single_source', existing, detail, now, run);
  }

  /** Whether a site's answer can be used: published, on the right date, and not the previous draw again. */
  private usable(
    source: SourceSummary['source'],
    result: SourceResult,
    expected: ExpectedDraw | undefined,
    previous: StoredDraw | null,
  ): Usable {
    if (result.status !== 'published') {
      return { draw: null, summary: { source, status: result.status, reason: result.reason } };
    }
    const draw = result.draw;
    if (expected && !expected.predicted && draw.drawDate && draw.drawDate !== expected.date) {
      return {
        draw: null,
        summary: { source, status: 'invalid', reason: `page date ${draw.drawDate}, draws index says ${expected.date}` },
      };
    }
    if (previous && sameBalls(previous.result.numbers, draw)) {
      // Two draws in a row with the same 6 numbers and bonus is practically impossible:
      // it's the sidebar trap (an unpublished page showing the latest draw).
      return {
        draw: null,
        summary: { source, status: 'invalid', reason: `same numbers as draw ${previous.result.drawNumber}` },
      };
    }
    return { draw, summary: { source, status: 'published' } };
  }

  private async store(
    drawNumber: number,
    main: SourceDraw,
    other: SourceDraw | null,
    status: StoredDrawStatus,
    existing: StoredDraw | null,
    detail: Record<string, unknown>,
    now: Date,
    run: RunUsage | undefined,
  ): Promise<IngestOutcome> {
    const nowIso = now.toISOString();
    const zeed = main.zeed ?? other?.zeed;
    const lotoPrizes = main.lotoPrizes ?? other?.lotoPrizes;
    const drawDate = main.drawDate ?? other?.drawDate ?? (detail.expectedDate as string | null) ?? null;
    if (!zeed || !lotoPrizes || !drawDate) {
      detail.notStoredBecause = !zeed ? 'no Zeed' : !lotoPrizes ? 'no prize table' : 'no draw date';
      return this.record(drawNumber, 'unpublished', existing?.status ?? 'pending', detail, now);
    }
    const zeedTop = main.zeedTop ?? other?.zeedTop ?? null;
    const top = zeedTop?.amountLbp ?? null;
    const draw: DrawResult = {
      drawNumber,
      drawDate,
      numbers: { main: [...main.main], bonus: main.bonus, zeed },
      lotoPrizes,
      zeedPrizes: { 5: top, 4: null, 3: null, 2: null },
    };
    // If the smaller prizes can't be read this time, keep what was read for this draw before.
    const before = existing?.result.numbers.zeed === zeed ? existing.result.zeedPrizes : null;
    const small = (await this.readSmallZeedPrizes(draw, detail)) ?? before;

    const stored: StoredDraw = {
      result: { ...draw, zeedPrizes: { ...draw.zeedPrizes, ...small, 5: top } },
      status,
      zeedWinners: zeedTop?.winners ?? null,
      sources: detail.sources as SourceSummary[],
      firstSeenAt: existing?.firstSeenAt ?? nowIso,
      fetchedAt: nowIso,
      confirmedAt: status === 'confirmed' ? nowIso : null,
    };
    await this.d.draws.save(stored);
    const outcome = await this.record(drawNumber, status, status, detail, now);
    this.d.logger.info('draw stored', { drawNumber, status, previousStatus: existing?.status ?? null });
    await this.d.onPublished.onDrawPublished(stored, existing?.status ?? null, now, run);
    return outcome;
  }

  /**
   * The 4/3/2-digit Zeed prizes listed for exactly this draw: from the dividends page while it
   * shows this draw, otherwise from the draw's own page. null when neither has them: customers
   * then see "amount unknown", never a guess, until the Zeed prize repair reads them.
   */
  private async readSmallZeedPrizes(draw: DrawResult, detail: Record<string, unknown>): Promise<SmallZeedPrizes | null> {
    const newest = await this.d.draws.latest();
    if (!newest || newest.result.drawNumber <= draw.drawNumber) {
      try {
        const dividends = await this.d.zeedDividends.fetchLatest();
        if (dividends?.drawNumber === draw.drawNumber) return dividends.small;
      } catch (err) {
        detail.zeedDividendsError = (err as Error).message;
      }
    }
    const page = await this.d.smallZeedPrizes.fetchPrizes(draw);
    if (page.status === 'published') return page.prizes;
    detail.smallZeedPrizes = `${page.status}: ${page.reason}`;
    this.d.logger.warn('4/3/2-digit Zeed prizes not read', { drawNumber: draw.drawNumber, reason: page.reason });
    return null;
  }

  private async conflict(
    drawNumber: number,
    primary: SourceDraw,
    secondary: SourceDraw,
    fields: string[],
    existing: StoredDraw | null,
    detail: Record<string, unknown>,
    now: Date,
    expected: ExpectedDraw | undefined,
  ): Promise<IngestOutcome> {
    const date = primary.drawDate ?? secondary.drawDate ?? expected?.date ?? null;
    let tieBreaker: Record<string, unknown> | null = null;
    if (date) {
      const tie = await this.d.tieBreaker.fetchByDate(date).catch(() => null);
      if (tie) {
        tieBreaker = {
          main: tie.main,
          bonus: tie.bonus,
          agreesWithPrimary: sameBalls(tie, primary),
          agreesWithSecondary: sameBalls(tie, secondary),
        };
      }
    }
    Object.assign(detail, {
      conflictFields: fields,
      primary: { main: primary.main, bonus: primary.bonus, zeed: primary.zeed, drawDate: primary.drawDate },
      secondary: { main: secondary.main, bonus: secondary.bonus, zeed: secondary.zeed, drawDate: secondary.drawDate },
      tieBreaker,
    });
    if (existing?.status === 'single_source') {
      // Never keep showing numbers that a second site now contradicts.
      await this.d.draws.delete(drawNumber);
      detail.demotedFrom = 'single_source';
      await this.d.onPublished.onDrawWithdrawn(drawNumber, now);
    }
    this.d.logger.warn('results sites disagree', { drawNumber, fields });
    return this.record(drawNumber, 'conflict', 'pending', detail, now);
  }

  private async record(
    drawNumber: number,
    outcome: DrawCheckOutcome,
    status: DrawStatus,
    detail: Record<string, unknown>,
    now: Date,
  ): Promise<IngestOutcome> {
    await this.d.checks.add({ drawNumber, checkedAt: now.toISOString(), outcome, detail });
    return { drawNumber, outcome, status, detail };
  }
}
