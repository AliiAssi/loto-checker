import type { Logger } from '../../core/logging';
import type { ISmallZeedPrizesSource } from '../../infrastructure/clients_interfaces/results-source.interface';
import type { StoredDraw } from '../../infrastructure/models/draw.model';
import type { TicketResult } from '../../infrastructure/models/ticket.model';
import type { ITicketResultRepository } from '../../infrastructure/repositories_interfaces/api.repository.interface';
import type { IDrawRepository } from '../../infrastructure/repositories_interfaces/draw.repository.interface';
import type { IMatchingService } from '../services_interfaces/matching.service.interface';
import type {
  IZeedPrizeRepairService,
  RepairedDraw,
  RepairedResult,
  ZeedPrizeRepairOptions,
  ZeedPrizeRepairReport,
} from '../services_interfaces/zeed-prize-repair.service.interface';
import { requestedDraws } from './requested-draws';

export interface ZeedPrizeRepairDeps {
  draws: IDrawRepository;
  results: ITicketResultRepository;
  smallZeedPrizes: ISmallZeedPrizesSource;
  matching: IMatchingService;
  maxDrawsPerRequest: number;
  logger: Logger;
}

/**
 * Confirmed draws are never fetched again, so a draw stored without its 4/3/2-digit Zeed prizes
 * stays that way, and results used to be checked with one fixed amount for every draw. For each
 * draw this reads the missing amounts, then checks its stored wins again, also when the amounts
 * stay unknown. Only amounts change, so nobody is notified. Safe to run again.
 */
export class ZeedPrizeRepairService implements IZeedPrizeRepairService {
  constructor(private readonly d: ZeedPrizeRepairDeps) {}

  async repair({ from, to, apply }: ZeedPrizeRepairOptions): Promise<ZeedPrizeRepairReport> {
    const draws: RepairedDraw[] = [];
    for (const drawNumber of requestedDraws(from, to, this.d.maxDrawsPerRequest)) {
      draws.push(await this.repairDraw(drawNumber, apply));
    }
    return { applied: apply, draws };
  }

  private async repairDraw(drawNumber: number, apply: boolean): Promise<RepairedDraw> {
    const stored = await this.d.draws.get(drawNumber);
    if (!stored) return { drawNumber, amounts: 'not_stored', zeedPrizes: null, results: [] };

    const { draw, amounts, reason } = await this.withSmallPrizes(stored);
    const { zeedPrizes } = draw.result;
    if (apply && amounts === 'read') await this.d.draws.setZeedPrizes(drawNumber, zeedPrizes);
    const results = await this.recheckWins(draw, apply);
    if (apply) this.d.logger.info('Zeed prizes repaired', { drawNumber, amounts, reason, results: results.length });
    return { drawNumber, amounts, ...(reason ? { reason } : {}), zeedPrizes, results };
  }

  private async withSmallPrizes(
    draw: StoredDraw,
  ): Promise<{ draw: StoredDraw; amounts: 'known' | 'read' | 'unknown'; reason?: string }> {
    const { zeedPrizes } = draw.result;
    if (zeedPrizes[4] && zeedPrizes[3] && zeedPrizes[2]) return { draw, amounts: 'known' };
    const page = await this.d.smallZeedPrizes.fetchPrizes(draw.result);
    if (page.status !== 'published') return { draw, amounts: 'unknown', reason: page.reason };
    return { draw: { ...draw, result: { ...draw.result, zeedPrizes: { ...zeedPrizes, ...page.prizes } } }, amounts: 'read' };
  }

  /** Checks the draw's stored wins against its amounts as they are now, and corrects those that differ. */
  private async recheckWins(draw: StoredDraw, apply: boolean): Promise<RepairedResult[]> {
    const { drawNumber, drawDate } = draw.result;
    const corrected: TicketResult[] = [];
    const report: RepairedResult[] = [];
    for (const before of await this.d.results.winsForDraw(drawNumber)) {
      // The stored result holds what was played, so the ticket itself isn't needed.
      const { result } = this.d.matching.check({
        lines: before.result.lines.map((line) => line.numbers),
        zeed: before.result.zeed?.ticketZeed ?? null,
        ticketVerified: true,
        drawNumber,
        drawDate,
        draw: { status: draw.status, result: draw.result },
      });
      if (!result) continue;
      if (result.totalLbp === before.result.totalLbp && result.totalKnown === before.result.totalKnown) continue;
      const totalLbp = result.totalKnown ? result.totalLbp : null;
      corrected.push({ ...before, totalLbp, totalKnown: result.totalKnown, result });
      report.push({ ticketId: before.ticketId, beforeLbp: before.totalLbp, afterLbp: totalLbp });
    }
    if (apply) await this.d.results.updateAmounts(corrected);
    return report;
  }
}
