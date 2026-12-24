import type { DrawResult } from '../../../domain/types';
import type { ZeedTier } from '../../../enums/zeed-tier';
import type { SmallZeedPrizesResult } from '../../clients_interfaces/results-source.interface';
import { findTables, firstCaptures, parseGroupedInt, tableRows } from './html';
import { smallZeedPrizes } from './parse-common';

// lebanon-loto.com Zeed page: /lottery/zeed/draw/{N}. One "t": this is not lebanon-lotto.com, our
// primary source. It lists the 4/3/2-digit prizes of any draw, past ones included.
//
// One table row per tier: [the winning ending printed backwards, "", "", amount]. The amount
// column is headed "Total Payouts", but it holds what one winner gets.
//
// TRAPS: every address answers 200.
// - A draw that isn't out yet shows the latest draw's page.
// - In the hour after a draw, its page has the right number and date, but digits 00000 and amounts of 0.
// - A draw the site has no data for looks the same, with a PHP warning in the first amount.
// So a page is used only when its number, date and digits are those of the draw we already know.

const HEADER = /<li>\s*Zeed Draw (\d+) on (\d{4}-\d{2}-\d{2})\s*<\/li>/;
const DIGIT = /class="loto_no_r bbb[1-5]"[^>]*>\s*(\d)\s*</g;

export function parseLebanonLotoZeedPage(html: string, draw: DrawResult): SmallZeedPrizesResult {
  const header = HEADER.exec(html);
  if (!header) return { status: 'invalid', reason: 'draw header not found (page layout changed?)' };
  if (Number(header[1]) !== draw.drawNumber) return { status: 'unpublished', reason: `page is for draw ${header[1]}` };
  if (header[2] !== draw.drawDate) return { status: 'invalid', reason: `page date ${header[2]}, ours is ${draw.drawDate}` };

  const { zeed } = draw.numbers;
  const digits = firstCaptures(html, DIGIT, 5).join('');
  if (digits !== zeed) {
    if (digits === '00000') return { status: 'unpublished', reason: 'no Zeed digits yet' };
    return { status: 'invalid', reason: `page shows Zeed "${digits}", ours is ${zeed}` };
  }

  const rows = findTables(html).flatMap(tableRows);
  /** null for a cell that isn't an amount; undefined when the row isn't there in the layout we know. */
  const amountOf = (tier: ZeedTier): number | null | undefined => {
    const ending = [...zeed.slice(-tier)].reverse().join('');
    const row = rows.find((r) => r[0] === ending);
    // The middle columns (winners, prize) are empty. If they get filled in, the last one may become a real total.
    if (row?.length !== 4 || row[1] !== '' || row[2] !== '') return undefined;
    return parseGroupedInt(row[3] ?? '');
  };
  const [top, four, three, two] = [amountOf(5), amountOf(4), amountOf(3), amountOf(2)];
  if (top === undefined || four === undefined || three === undefined || two === undefined) {
    return { status: 'invalid', reason: 'prize rows not found (page layout changed?)' };
  }
  const known = draw.zeedPrizes[5];
  if (top && known && top !== known) {
    return { status: 'invalid', reason: `page lists ${top} for all 5 digits, ours is ${known}` };
  }
  const prizes = smallZeedPrizes(four, three, two);
  return prizes ? { status: 'published', prizes } : { status: 'unpublished', reason: 'no 4/3/2-digit prizes listed' };
}
