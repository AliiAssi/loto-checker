import { describe, expect, it } from 'vitest';
import type { DrawResult } from '../../../src/domain/types';
import { decodeEntities, isoDate, parseGroupedInt, tableRows, textOf } from '../../../src/infrastructure/clients/results/html';
import { parseLebanonLotoZeedPage } from '../../../src/infrastructure/clients/results/lebanon-loto.parser';
import {
  parseLebanonLottoDrawPage,
  parseLebanonLottoDrawsIndex,
  parseLebanonLottoZeedIndex,
} from '../../../src/infrastructure/clients/results/lebanon-lotto.parser';
import {
  parseLotoLibanaisLotoPage,
  parseLotoLibanaisZeedPage,
} from '../../../src/infrastructure/clients/results/loto-libanais.parser';
import { parseLotteryGuruPage } from '../../../src/infrastructure/clients/results/lotteryguru.parser';
import { smallZeedPrizes } from '../../../src/infrastructure/clients/results/parse-common';
import { DRAW_2473, DRAW_2474, FULL_ZEED, HALF_ZEED, withoutSmallZeed } from '../../helpers/draws';
import { allHtmlFixtureNames, htmlFixture } from '../../helpers/fixtures';

// Every saved page must be covered here: the last test fails when a new fixture has no test.
const covered = new Set<string>();
const page = (name: string) => {
  covered.add(name);
  return htmlFixture(name);
};

describe('lebanon-lotto.com draw pages (primary)', () => {
  it.each([
    ['lebanon-lotto_draw_2473_published.html', DRAW_2473, 542_828_423, 2],
    ['lebanon-lotto_draw_2474_published.html', DRAW_2474, 533_333_333, 3],
  ])('%s parses to the known-good result', (file, expected, zeedPrize, zeedWinners) => {
    const result = parseLebanonLottoDrawPage(page(file), expected.drawNumber);
    expect(result.status).toBe('published');
    if (result.status !== 'published') return;
    expect(result.draw).toEqual({
      source: 'lebanon-lotto',
      drawNumber: expected.drawNumber,
      drawDate: expected.drawDate,
      main: expected.numbers.main,
      bonus: expected.numbers.bonus,
      zeed: expected.numbers.zeed,
      lotoPrizes: expected.lotoPrizes,
      zeedTop: { amountLbp: zeedPrize, winners: zeedWinners },
    });
  });

  it.each(['lebanon-lotto_draw_2475_UNPUBLISHED_trap.html', 'lebanon-lotto_draw_2475_UNPUBLISHED_trap_live2.html'])(
    'TRAP: %s shows 2474 balls in its sidebar but parses as NOT published',
    (file) => {
      const html = page(file);
      expect(html).toContain('lotto_balls_new'); // the sidebar's balls really are there
      expect(parseLebanonLottoDrawPage(html, 2475)).toEqual({
        status: 'unpublished',
        reason: 'prize table has no amounts yet',
      });
    },
  );

  it('refuses a page for another draw', () => {
    expect(parseLebanonLottoDrawPage(htmlFixture('lebanon-lotto_draw_2474_published.html'), 2475)).toEqual({
      status: 'invalid',
      reason: 'page is for draw 2474, not 2475',
    });
  });

  it('reports a layout change instead of guessing', () => {
    expect(parseLebanonLottoDrawPage('<html><body>maintenance</body></html>', 2474).status).toBe('invalid');
  });

  it('parses the 150 KB page well within the 10 ms CPU budget', () => {
    const html = htmlFixture('lebanon-lotto_draw_2474_published.html');
    const runs = 30;
    const start = performance.now();
    for (let i = 0; i < runs; i++) parseLebanonLottoDrawPage(html, 2474);
    const perParse = (performance.now() - start) / runs;
    console.info(`lebanon-lotto draw page parse: ${perParse.toFixed(2)} ms`);
    expect(perParse).toBeLessThan(5);
  });
});

describe('lebanon-lotto.com Zeed dividends and draws index', () => {
  it('reads the latest Zeed prizes, including the 4/3/2-digit ones', () => {
    expect(parseLebanonLottoZeedIndex(page('lebanon-lotto_zeed_index_latest_2474.html'))).toEqual({
      drawNumber: 2474,
      drawDate: '2026-12-10',
      top: { amountLbp: 533_333_333, winners: 3 },
      small: FULL_ZEED,
    });
  });

  it('gives nothing on the evening of a draw, while the amounts say "Not Yet Released!!"', () => {
    const html = page('lebanon-lotto_zeed_index_2478_UNPUBLISHED.html');
    expect(html).toContain('ZEED Dividents for draw 2478');
    expect(parseLebanonLottoZeedIndex(html)).toBeNull();
  });

  it('reads every 2026 draw number and date, including the irregular ones', () => {
    const entries = parseLebanonLottoDrawsIndex(page('lebanon-lotto_past_results_2026.html'));
    expect(entries).toHaveLength(95);
    expect(entries[0]).toEqual({ number: 2380, date: '2026-01-01' });
    expect(entries.at(-1)).toEqual({ number: 2474, date: '2026-12-10' });
    expect(entries).toContainEqual({ number: 2404, date: '2026-04-07' }); // a Tuesday
    expect(entries.map((e) => e.number)).toEqual(Array.from({ length: 95 }, (_, i) => 2380 + i));
  });
});

describe('loto-libanais.com (secondary)', () => {
  it('parses draw 2474, reading the prize columns the right way round despite the swapped header', () => {
    const result = parseLotoLibanaisLotoPage(page('loto-libanais_loto_2474.html'), 2474);
    expect(result.status).toBe('published');
    if (result.status !== 'published') return;
    expect(result.draw).toMatchObject({
      drawNumber: 2474,
      drawDate: '2026-12-10',
      main: DRAW_2474.numbers.main,
      bonus: DRAW_2474.numbers.bonus,
      zeed: null,
      lotoPrizes: DRAW_2474.lotoPrizes,
    });
  });

  it('reads the Zeed page (total winnings ÷ winners = per-winner prize)', () => {
    expect(parseLotoLibanaisZeedPage(page('loto-libanais_zeed_2474.html'), 2474)).toEqual({
      status: 'published',
      zeed: { drawNumber: 2474, drawDate: '2026-12-10', zeed: '49225', zeedTop: { amountLbp: 533_333_333, winners: 3 } },
    });
  });

  it('an unpublished draw has no balls and no Zeed digits', () => {
    expect(parseLotoLibanaisLotoPage(page('loto-libanais_loto_2475_UNPUBLISHED.html'), 2475)).toEqual({
      status: 'unpublished',
      reason: 'no ball images yet',
    });
    expect(parseLotoLibanaisZeedPage(page('loto-libanais_zeed_2475_UNPUBLISHED.html'), 2475)).toEqual({
      status: 'unpublished',
      reason: 'no Zeed digits yet',
    });
  });

  it('refuses a page for another draw', () => {
    expect(parseLotoLibanaisLotoPage(htmlFixture('loto-libanais_loto_2474.html'), 2475).status).toBe('invalid');
  });

  it('the near-empty page it serves when throttled is an error, not "unpublished"', () => {
    const stub = page('loto-libanais_blocked_stub.html');
    const blocked = { status: 'invalid', reason: 'empty page (rate-limited?)' };
    expect(parseLotoLibanaisLotoPage(stub, 2466)).toEqual(blocked);
    expect(parseLotoLibanaisZeedPage(stub, 2466)).toEqual(blocked);
  });

  it('both sites agree on draw 2474', () => {
    const a = parseLebanonLottoDrawPage(htmlFixture('lebanon-lotto_draw_2474_published.html'), 2474);
    const b = parseLotoLibanaisLotoPage(htmlFixture('loto-libanais_loto_2474.html'), 2474);
    if (a.status !== 'published' || b.status !== 'published') throw new Error('expected both published');
    expect(b.draw.main).toEqual(a.draw.main);
    expect(b.draw.bonus).toBe(a.draw.bonus);
    expect(b.draw.lotoPrizes).toEqual(a.draw.lotoPrizes);
  });
});

describe('lebanon-loto.com (one "t"): the 4/3/2-digit Zeed prizes of any draw', () => {
  const zeedPage = (html: string, draw: DrawResult) => parseLebanonLotoZeedPage(html, withoutSmallZeed(draw));
  /** Another draw, with only what the page is compared with. */
  const draw = (drawNumber: number, drawDate: string, zeed: string): DrawResult => ({
    ...DRAW_2474,
    drawNumber,
    drawDate,
    numbers: { ...DRAW_2474.numbers, zeed },
    zeedPrizes: { 5: null, 4: null, 3: null, 2: null },
  });

  it.each([
    ['lebanon-loto_zeed_2473.html', DRAW_2473, HALF_ZEED],
    ['lebanon-loto_zeed_2474.html', DRAW_2474, FULL_ZEED],
    ['lebanon-loto_zeed_2440_no_top_winner.html', draw(2440, '2026-08-13', '54715'), FULL_ZEED],
  ])('%s: reads the level of that draw', (file, expected, prizes) => {
    expect(zeedPage(page(file), expected)).toEqual({ status: 'published', prizes });
  });

  it("TRAP: a draw that isn't out yet gets the latest draw's page", () => {
    const next = draw(2475, '2026-12-14', '28533');
    expect(zeedPage(htmlFixture('lebanon-loto_zeed_2474.html'), next)).toEqual({ status: 'unpublished', reason: 'page is for draw 2474' });
  });

  it('TRAP: right after a draw, the page has its number and date but digits 00000 and amounts of 0', () => {
    const html = page('lebanon-loto_zeed_2478_UNPUBLISHED.html');
    expect(zeedPage(html, draw(2478, '2026-12-24', '12345'))).toEqual({ status: 'unpublished', reason: 'no Zeed digits yet' });
    // Even if 00000 is what was really drawn, amounts of 0 are never prizes.
    expect(zeedPage(html, draw(2478, '2026-12-24', '00000'))).toEqual({
      status: 'unpublished',
      reason: 'no 4/3/2-digit prizes listed',
    });
  });

  it('TRAP: a draw the site has no data for looks the same, with a PHP warning', () => {
    const html = page('lebanon-loto_zeed_727_NO_DATA.html');
    expect(html).toContain('<b>Warning</b>');
    expect(zeedPage(html, draw(727, '2009-11-16', '12345'))).toEqual({ status: 'unpublished', reason: 'no Zeed digits yet' });
  });

  it('uses nothing from a page that lists only the 5-digit prize', () => {
    const html = htmlFixture('lebanon-loto_zeed_2473.html').replace(/<td>(10,000,000|800,000|80,000)<\/td>/g, '<td>0</td>');
    expect(zeedPage(html, DRAW_2473)).toEqual({ status: 'unpublished', reason: 'no 4/3/2-digit prizes listed' });
  });

  it('refuses a page whose date, digits or 5-digit prize are not those of our draw', () => {
    const html = htmlFixture('lebanon-loto_zeed_2473.html');
    expect(zeedPage(html, { ...DRAW_2473, drawDate: '2026-12-08' })).toEqual({
      status: 'invalid',
      reason: 'page date 2026-12-07, ours is 2026-12-08',
    });
    expect(zeedPage(html, { ...DRAW_2473, numbers: { ...DRAW_2473.numbers, zeed: '67343' } })).toEqual({
      status: 'invalid',
      reason: 'page shows Zeed "67342", ours is 67343',
    });
    // Two winners: if the column ever holds real totals, it says 1,085,656,846 and nothing is used.
    expect(zeedPage(html.replace('542,828,423', '1,085,656,846'), DRAW_2473)).toEqual({
      status: 'invalid',
      reason: 'page lists 1085656846 for all 5 digits, ours is 542828423',
    });
  });

  it('reports a layout change instead of guessing', () => {
    expect(zeedPage('<html><body>maintenance</body></html>', DRAW_2473).status).toBe('invalid');
    // The winners and prize columns are empty today. If they get filled, the last column may change meaning.
    const filled = htmlFixture('lebanon-loto_zeed_2473.html').replaceAll('<td></td>', '<td>5</td>');
    expect(zeedPage(filled, DRAW_2473)).toEqual({ status: 'invalid', reason: 'prize rows not found (page layout changed?)' });
  });
});

describe('the 4/3/2-digit prizes are taken together or not at all', () => {
  it.each([
    [20_000_000, 1_600_000, 160_000, FULL_ZEED],
    [10_000_000, 800_000, 80_000, HALF_ZEED],
    [5_000_000, 400_000, 40_000, { 4: 5_000_000, 3: 400_000, 2: 40_000 }], // as in 2023: levels aren't hard-coded
    [20_000_000, 1_600_000, 0, null],
    [20_000_000, null, 160_000, null],
    [20_000_000, 1_600_000, undefined, null],
    [1_600_000, 160_000, 400_000_000, null], // shifted by a row
  ])('%s / %s / %s', (four, three, two, expected) => {
    expect(smallZeedPrizes(four, three, two)).toEqual(expected);
  });
});

describe('lotteryguru.com (tie-breaker, by date)', () => {
  it('reads the latest result', () => {
    expect(parseLotteryGuruPage(page('lotteryguru_latest_2026-12-10.html'))).toEqual([
      { date: '2026-12-10', main: [1, 6, 7, 13, 37, 41], bonus: 31 },
    ]);
  });

  it('reads the history page', () => {
    const results = parseLotteryGuruPage(page('lotteryguru_history_page1.html'));
    expect(results).toHaveLength(10);
    expect(results).toContainEqual({ date: '2026-12-07', main: [4, 11, 20, 21, 22, 30], bonus: 32 });
  });
});

describe('HTML helpers', () => {
  it('decodes entities and collapses whitespace', () => {
    expect(decodeEntities('a&nbsp;&amp;&#39;b&#x41;')).toBe("a &'bA");
    expect(textOf('<p> Numbers &amp;\n Dividents </p>')).toBe('Numbers & Dividents');
  });

  it('reads table cells', () => {
    expect(tableRows('<table><tr><td>a</td><th> b </th></tr><tr><td></td></tr></table>')).toEqual([['a', 'b'], ['']]);
  });

  it.each([
    ['7,485,516,500', 7_485_516_500],
    ['400', 400],
    ['21178', 21_178],
    ['1,32', null],
    ['', null],
    ['12 LBP', null],
  ])('parseGroupedInt(%j) = %j', (text, expected) => {
    expect(parseGroupedInt(text)).toBe(expected);
  });

  it('builds ISO dates from month names', () => {
    expect(isoDate('Dec', '7', '2026')).toBe('2026-12-07');
    expect(isoDate('Xyz', '7', '2026')).toBeNull();
  });
});

describe('draw 2475 (the golden ticket\'s draw), once published', () => {
  it('both sites parse to the same numbers and prizes', () => {
    const a = parseLebanonLottoDrawPage(page('lebanon-lotto_draw_2475_published.html'), 2475);
    const b = parseLotoLibanaisLotoPage(page('loto-libanais_loto_2475.html'), 2475);
    const z = parseLotoLibanaisZeedPage(page('loto-libanais_zeed_2475.html'), 2475);
    if (a.status !== 'published' || b.status !== 'published' || z.status !== 'published') {
      throw new Error(`expected published: ${a.status} ${b.status} ${z.status}`);
    }
    expect(a.draw).toMatchObject({ drawDate: '2026-12-14', main: [9, 24, 25, 31, 38, 40], bonus: 37, zeed: '28533' });
    expect(b.draw.main).toEqual(a.draw.main);
    expect(b.draw.bonus).toBe(a.draw.bonus);
    expect(b.draw.lotoPrizes).toEqual(a.draw.lotoPrizes);
    expect(z.zeed.zeed).toBe('28533');
  });
});

describe('fixture coverage', () => {
  it('every saved results page has a parser test', () => {
    expect(allHtmlFixtureNames().filter((f) => !covered.has(f))).toEqual([]);
  });
});
