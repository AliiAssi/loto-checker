import { isoDate, textOf } from './html';
import { ballsProblem } from './parse-common';

// lotteryguru.com Lebanon Loto pages (latest result, and the history list): blocks marked
// "lg-line" with a date ("10 Dec 2026") and <li class="lg-number">, the bonus marked
// "lg-reversed". Numbers only, no draw numbers: used only as a tie-breaker.

export interface GuruResult {
  date: string;
  main: number[];
  bonus: number;
}

const NUMBER_ITEM = /<li class="lg-number( lg-reversed)?">\s*(\d{1,2})\s*<\/li>/g;

export function parseLotteryGuruPage(html: string): GuruResult[] {
  const results: GuruResult[] = [];
  const chunks = html.split(/class="[^"]*\blg-line\b[^"]*"/).slice(1);
  for (const chunk of chunks) {
    const listStart = chunk.search(/<ul class="lg-numbers/);
    if (listStart < 0) continue;
    const dateMatch = /(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/.exec(textOf(chunk.slice(0, listStart)));
    const date = dateMatch ? isoDate(dateMatch[2] ?? '', dateMatch[1] ?? '', dateMatch[3] ?? '') : null;
    const list = chunk.slice(listStart, chunk.indexOf('</ul>', listStart));
    const main: number[] = [];
    let bonus: number | undefined;
    for (const m of list.matchAll(NUMBER_ITEM)) {
      if (m[1]) bonus = Number(m[2]);
      else main.push(Number(m[2]));
    }
    if (date && !ballsProblem(main, bonus) && bonus !== undefined) {
      results.push({ date, main: main.sort((a, b) => a - b), bonus });
    }
  }
  return results;
}
