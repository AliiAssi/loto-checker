import type { PrizeAmount } from '../../../domain/types';
import type { PrizeTier } from '../../../enums/prize-tier';
import type { SourceResult } from '../../clients_interfaces/results-source.interface';
import { findTables, firstCaptures, isoDate, parseGroupedInt, tableRows, textOf } from './html';
import { ballsProblem, completePrizes, prizeAmount, tierFromCounts } from './parse-common';

// loto-libanais.com: /loto/results/{N} and /zeed/results/{N}.
// Numbers are in image names, in order. An unpublished draw answers 200 with no ball images
// and no prize table.
//
// TRAP: the prize table's header says "PRIZES (LBP) | NO. OF WINNERS", but the columns are
// the other way round: "5 Good Numbers + 1 Additional | 1 | 7,485,516,500" means 1 winner
// of 7,485,516,500. The cross-check against lebanon-lotto.com would catch a future swap.

const MAIN_BALL = /\/images\/loto\/loto-libanais-lldj-lebanon-(\d{1,2})\.gif/g;
const BONUS_BALL = /\/images\/lotto_balls\/loto-libanais-lldj-lebanon-(\d{1,2})\.gif/g;
const ZEED_DIGIT = /\/images\/zeed\/zeed-numbers-zeed-results-loto-libanais-(\d)\.gif/g;
const PRIZE_LABEL = /^(\d) Good Numbers( \+ 1 Additional)?$/i;

// When requests come too fast, the site answers 200 with an almost empty page (no "Loto Draw …"
// line at all). That's not "unpublished": report it as invalid so nobody mistakes it for news.
function isEmptyShell(html: string, game: 'Loto' | 'Zeed'): boolean {
  return !new RegExp(`${game} Draw\\b`).test(textOf(html));
}

function pageDrawAndDate(html: string, game: 'Loto' | 'Zeed'): { drawNumber: number | null; drawDate: string | null } {
  const m = new RegExp(`${game} Draw (\\d+ )?([A-Z][a-z]{2}) (\\d{1,2}), (\\d{4})`).exec(textOf(html));
  if (!m) return { drawNumber: null, drawDate: null };
  return {
    drawNumber: m[1] ? Number(m[1].trim()) : null,
    drawDate: isoDate(m[2] ?? '', m[3] ?? '', m[4] ?? ''),
  };
}

export function parseLotoLibanaisLotoPage(html: string, drawNumber: number): SourceResult {
  const main = firstCaptures(html, MAIN_BALL, 6).map(Number);
  const bonus = firstCaptures(html, BONUS_BALL, 1).map(Number)[0];
  if (main.length === 0 && bonus === undefined) {
    return isEmptyShell(html, 'Loto')
      ? { status: 'invalid', reason: 'empty page (rate-limited?)' }
      : { status: 'unpublished', reason: 'no ball images yet' };
  }

  const page = pageDrawAndDate(html, 'Loto');
  if (page.drawNumber !== null && page.drawNumber !== drawNumber) {
    return { status: 'invalid', reason: `page is for draw ${page.drawNumber}, not ${drawNumber}` };
  }
  const problem = ballsProblem(main, bonus);
  if (problem || bonus === undefined) return { status: 'invalid', reason: `balls: ${problem}` };

  const found: Partial<Record<PrizeTier, PrizeAmount>> = {};
  for (const row of findTables(html).flatMap(tableRows)) {
    const label = PRIZE_LABEL.exec(row[0] ?? '');
    if (!label || row.length < 3) continue;
    const tier = tierFromCounts(Number(label[1]), Boolean(label[2]));
    const winners = parseGroupedInt(row[1] ?? ''); // see TRAP above
    const amount = parseGroupedInt(row[2] ?? '');
    if (tier && winners !== null && amount !== null) found[tier] = prizeAmount(amount, winners);
  }
  const lotoPrizes = completePrizes(found);
  if (!lotoPrizes) return { status: 'unpublished', reason: 'prize table not complete yet' };

  return {
    status: 'published',
    draw: {
      source: 'loto-libanais',
      drawNumber,
      drawDate: page.drawDate,
      main: [...main].sort((a, b) => a - b),
      bonus,
      zeed: null, // on the separate Zeed page
      lotoPrizes,
      zeedTop: null,
    },
  };
}

export interface LotoLibanaisZeed {
  drawNumber: number;
  drawDate: string | null;
  zeed: string;
  zeedTop: { amountLbp: number | null; winners: number } | null;
}

export type ZeedPageResult =
  | { status: 'published'; zeed: LotoLibanaisZeed }
  | { status: 'unpublished'; reason: string }
  | { status: 'invalid'; reason: string };

export function parseLotoLibanaisZeedPage(html: string, drawNumber: number): ZeedPageResult {
  const digits = firstCaptures(html, ZEED_DIGIT, 6);
  if (digits.length === 0) {
    return isEmptyShell(html, 'Zeed')
      ? { status: 'invalid', reason: 'empty page (rate-limited?)' }
      : { status: 'unpublished', reason: 'no Zeed digits yet' };
  }
  if (digits.length !== 5) return { status: 'invalid', reason: `found ${digits.length} Zeed digits` };

  const page = pageDrawAndDate(html, 'Zeed');
  if (page.drawNumber !== null && page.drawNumber !== drawNumber) {
    return { status: 'invalid', reason: `page is for draw ${page.drawNumber}, not ${drawNumber}` };
  }

  // "Zeed Winnings: 1,599,999,999 L.L. (3) Winning Tickets" is the TOTAL shared by the winners.
  const winnings = /Zeed Winnings: ([\d,]+) L\.L\. \((\d+)\) Winning Tickets/i.exec(textOf(html));
  let zeedTop: LotoLibanaisZeed['zeedTop'] = null;
  if (winnings) {
    const total = parseGroupedInt(winnings[1] ?? '');
    const winners = Number(winnings[2]);
    if (total !== null) zeedTop = { amountLbp: winners > 0 ? Math.round(total / winners) : null, winners };
  }

  return {
    status: 'published',
    zeed: { drawNumber, drawDate: page.drawDate, zeed: digits.join(''), zeedTop },
  };
}
