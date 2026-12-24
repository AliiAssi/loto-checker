import type { DrawEntry } from '../../../domain/schedule';
import type { PrizeAmount } from '../../../domain/types';
import type { PrizeTier } from '../../../enums/prize-tier';
import type { SourceResult, ZeedDividends } from '../../clients_interfaces/results-source.interface';
import { findTables, firstCaptures, parseGroupedInt, tableRows, textOf } from './html';
import { ballsProblem, completePrizes, prizeAmount, smallZeedPrizes, tierFromCounts } from './parse-common';

// lebanon-lotto.com draw page: /lebanese-loto-results/draw-number/{N}.php
//
// The numbers exist only in image file names (the page text is buggy). The draw's own balls
// come first, in a JS preload block. TRAP: a draw that isn't published yet still answers 200
// with the right number and date in its header, but its only ball images are the sidebar's
// *latest* draw. So a draw counts as published only when its prize table has amounts.

const MAIN_BALL = /lotto_balls_new\/[^"'\s]*?_(\d{1,2})\.gif/g;
const BONUS_BALL = /lotto_balls\/[^"'\s]*?_(\d{1,2})\.gif/g;
const ZEED_DIGIT = /zeed_numbers\/[^"'\s]*?_(\d)\.gif/g;
const HEADER = /Numbers & Dividents for Loto draw (\d+), Loto Lebanon (\d{4}-\d{2}-\d{2})/;
const PRIZE_LABEL = /^(\d) Loto Winning Numbers( \+ bonus ball)?$/i;

function parseWinners(text: string): number | null {
  if (/^No Win$/i.test(text)) return 0;
  const m = /^([\d,]+) Persons? Won$/i.exec(text);
  return m ? parseGroupedInt(m[1] ?? '') : null;
}

function parseAmount(text: string): number | null {
  const m = /^([\d,]+) LBP$/i.exec(text);
  return m ? parseGroupedInt(m[1] ?? '') : null;
}

export function parseLebanonLottoDrawPage(html: string, drawNumber: number): SourceResult {
  const tables = findTables(html, 'bordereddetails');

  const header = tables.map((t) => HEADER.exec(textOf(t))).find(Boolean);
  if (!header) return { status: 'invalid', reason: 'draw header not found (page layout changed?)' };
  if (Number(header[1]) !== drawNumber) {
    return { status: 'invalid', reason: `page is for draw ${header[1]}, not ${drawNumber}` };
  }
  const drawDate = header[2] ?? null;

  // Prize rows: [winners, label, amount].
  const found: Partial<Record<PrizeTier, PrizeAmount>> = {};
  let rowsSeen = 0;
  for (const row of tables.flatMap(tableRows)) {
    const label = PRIZE_LABEL.exec(row[1] ?? '');
    if (!label || row.length < 3) continue;
    rowsSeen++;
    const tier = tierFromCounts(Number(label[1]), Boolean(label[2]));
    const winners = parseWinners(row[0] ?? '');
    const amount = parseAmount(row[2] ?? '');
    if (tier && winners !== null && amount !== null) found[tier] = prizeAmount(amount, winners);
  }
  if (rowsSeen === 0) return { status: 'invalid', reason: 'prize table not found (page layout changed?)' };
  const lotoPrizes = completePrizes(found);
  if (!lotoPrizes) return { status: 'unpublished', reason: 'prize table has no amounts yet' };

  const main = firstCaptures(html, MAIN_BALL, 6).map(Number);
  const bonus = firstCaptures(html, BONUS_BALL, 1).map(Number)[0];
  const problem = ballsProblem(main, bonus);
  if (problem || bonus === undefined) return { status: 'invalid', reason: `balls: ${problem}` };

  const zeedDigits = firstCaptures(html, ZEED_DIGIT, 5);
  const zeed = zeedDigits.length === 5 ? zeedDigits.join('') : null;

  // Zeed row: [winners, "Person Won", "", "542,828,423 LBP of ZEED Lottery"].
  let zeedTop: { amountLbp: number | null; winners: number } | null = null;
  for (const row of tables.flatMap(tableRows)) {
    const joined = row.join(' ');
    const amount = /([\d,]+) LBP of ZEED Lottery/i.exec(joined);
    if (!amount) continue;
    const winners = /No Win/i.test(joined) ? 0 : parseGroupedInt(row[0] ?? '');
    const value = parseGroupedInt(amount[1] ?? '');
    if (winners !== null && value !== null) zeedTop = { amountLbp: winners > 0 ? value : null, winners };
    break;
  }

  return {
    status: 'published',
    draw: {
      source: 'lebanon-lotto',
      drawNumber,
      drawDate,
      main: [...main].sort((a, b) => a - b),
      bonus,
      zeed,
      lotoPrizes,
      zeedTop,
    },
  };
}

// /zeed/index.php: the latest draw's Zeed dividends, the only page of this site that lists the
// 4/3/2-digit prizes: [winners, "Persons each won", "", "LBP 533,333,333"], then three rows with
// only an amount, such as "LBP 20,000,000", "LBP 1,600,000", "LBP 160,000". Until the draw's
// amounts are out, each row says "Not Yet Released!!".
export function parseLebanonLottoZeedIndex(html: string): ZeedDividends | null {
  for (const table of findTables(html, 'bordereddetails')) {
    const rows = tableRows(table);
    const head = rows.map((r) => /ZEED Dividents for draw (\d+), (\d{4}-\d{2}-\d{2})/i.exec(r.join(' '))).find(Boolean);
    if (!head) continue;
    const amountRows = rows.filter((r) => /LBP [\d,]+/.test(r.join(' ')));
    const amounts = amountRows.map((r) => parseGroupedInt(/LBP ([\d,]+)/.exec(r.join(' '))?.[1] ?? ''));
    const winners = parseGroupedInt(amountRows[0]?.[0] ?? '') ?? (/No Win/i.test(amountRows[0]?.join(' ') ?? '') ? 0 : null);
    const [top, four, three, two] = amounts;
    const small = smallZeedPrizes(four, three, two);
    if (top == null || !small || winners === null) return null;
    return {
      drawNumber: Number(head[1]),
      drawDate: head[2] ?? '',
      top: { amountLbp: winners > 0 ? top : null, winners },
      small,
    };
  }
  return null;
}

// past_results_list.php?pastyearsresults=YYYY: one link per draw, with the date in a "drawlist" paragraph.
const INDEX_ROW = /draw-number\/(\d+)\.php"[^>]*>\s*<p class="drawlist">(\d{4}-\d{2}-\d{2})<\/p>/g;

export function parseLebanonLottoDrawsIndex(html: string): DrawEntry[] {
  const byNumber = new Map<number, string>();
  for (const m of html.matchAll(INDEX_ROW)) byNumber.set(Number(m[1]), m[2] ?? '');
  return [...byNumber].map(([number, date]) => ({ number, date })).sort((a, b) => a.number - b.number);
}
