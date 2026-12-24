"""Download past Loto and Zeed draws, who won how much, and the next jackpot, from the web into data/.

    uv run collect.py              add whatever is new
    uv run collect.py --pages 50   read at most 50 Zeed pages this time (0: no Zeed, which the pick does not need)

The Loto numbers and the older winner counts come from two public datasets. Newer draws are read one
page at a time from lebanon-loto.com, and so is Zeed, which has no dataset. The next jackpot comes
from lebanon-lotto.com, a different site. The first run takes a while. It can be stopped at any time,
and the next run carries on from there.
"""

import argparse
import csv
import gzip
import html
import io
import re
import sqlite3
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from itertools import groupby

from data import DATA, LOTO_FILE, NEXT_JACKPOT_FILE, WINNERS_FILE, ZEED_FILE, load_winners, parse_loto, read_zeed_file

LOTO_URL = "https://raw.githubusercontent.com/husseinelsaadii/scrap-loto-libanais-data/main/loto_results_clean.csv"
PAGE_URL = "https://www.lebanon-loto.com/lottery/loto/draw/{}"
ZEED_URL = "https://www.lebanon-loto.com/lottery/zeed/draw/{}"
JACKPOT_URL = "https://www.lebanon-lotto.com/lebanese-loto-results/draw-number/{}.php"
# Winner counts of draws 1 to 2458, by the authors of lebanese-loto-research. It has no licence, so keep the copy private.
OLD_WINNERS_URL = "https://raw.githubusercontent.com/wasmar404/lebanese-loto-research/main/data/loto_database.sqlite"
LONGEST_BREAK_DAYS = 10  # draws are twice a week; holidays move them by a few days
FIRST_ZEED_DRAW = 614  # 16 October 2008
READERS = 4  # pages read at the same time, each reader pausing in between, to go easy on the site
PAUSE_SECONDS = 1

ZEED_DIGITS = re.compile(r'class="draw_no">Zeed Draw (\d+)</span></div>((?:\s*<div class="loto_no_r bbb\d">\d</div>){5})')
ZEED_DATE = re.compile(r"Zeed Draw (\d+) on (\d{4}-\d{2}-\d{2})")
NEXT_JACKPOT = re.compile(r"Next <strong>Lotto Lebanon</strong> Estimated Jackpot <strong>\$ ([\d,]+)</strong>")


def download(url: str) -> bytes:
    request = urllib.request.Request(
        url, headers={"User-Agent": "Mozilla/5.0 (compatible; loto-learning-project)", "Accept-Encoding": "gzip"}
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        body = response.read()
        packed = response.headers.get("Content-Encoding") == "gzip"
    return gzip.decompress(body) if packed else body


def read_page(url: str) -> str:
    for wait in (PAUSE_SECONDS, 10, 60):
        time.sleep(wait)
        try:
            return download(url).decode("utf-8", "replace")
        except OSError as error:
            print(f"  {url}: {error}", flush=True)
    sys.exit("The site is not answering. Nothing is lost: run this again later.")


def as_csv(rows: list[dict]) -> str:
    text = io.StringIO()
    writer = csv.DictWriter(text, rows[0].keys(), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return text.getvalue()


def winners_row(draw: int, won: tuple, each: tuple, together: tuple) -> dict[str, int]:
    """A row of winners.csv. The lists go from the jackpot down to 3 right: how many won, what each got, and its total."""
    counts = dict(zip(["six", "five_bonus", "five", "four", "three"], won))
    pools = dict(zip(["six_pool", "five_bonus_pool", "five_pool", "four_pool"], together))
    return {"draw_number": draw, **counts, **pools, "three_prize": each[4]}


def parse_loto_page(page: str, draw: int) -> tuple[dict, dict] | None:
    """The draw and its winners, as rows of loto.csv and winners.csv, or None when the page has no result yet."""
    text = re.sub(r"(?is)<(script|style).*?</\1>|<[^>]+>", " ", page)
    text = " ".join(html.unescape(text).split())
    day = re.search(rf"Loto Lebanon {draw} on \w+, (\w+ \d+, \d{{4}})", text)
    numbers = re.search(rf"Loto Draw {draw} ((?:\d\d ){{6}})\+ (\d\d)", text)
    # One line per prize, from the jackpot down to 3 right: how many won, what each got, and its total.
    prizes = re.findall(r"Good Numbers(?: \+ 1)? \+ Loto Lebanon ([\d,]+) ([\d,]+) ([\d,]+)", text)[:5]
    if not day or not numbers or len(prizes) != 5:
        return None
    won, each, together = zip(*([int(value.replace(",", "")) for value in prize] for prize in prizes))
    if won[4] == 0:
        return None  # thousands of tickets have 3 right in every draw: the counts are not in yet
    held = datetime.strptime(day[1], "%b %d, %Y").date()
    main = dict(zip(["n1", "n2", "n3", "n4", "n5", "n6"], map(int, numbers[1].split())))
    loto = {"draw_number": draw, "date": held.isoformat(), "weekday": f"{held:%a}", **main, "bonus": int(numbers[2])}
    return loto, winners_row(draw, won, each, together)


def old_winners() -> dict[int, dict[str, int]]:
    database = sqlite3.connect(":memory:")
    database.deserialize(download(OLD_WINNERS_URL))
    prizes = database.execute(
        "SELECT draw, winning_grids, prize_per_grid_lbp, total_lbp FROM prizes JOIN draws USING (draw)"
        " WHERE analysis_include ORDER BY draw, rank"
    )
    rows = {}
    for draw, five in groupby(prizes, key=lambda prize: prize[0]):
        _, won, each, together = zip(*five)
        rows[draw] = winners_row(draw, won, each, together)
    return rows


def collect_loto() -> list[dict]:
    """The numbers of every draw, and its winners. Where the datasets stop, the site's pages go on."""
    text = download(LOTO_URL).decode()
    last = parse_loto(text)[-1]["draw"]  # also refuses a broken file before the good one is replaced
    draws = list(csv.DictReader(text.splitlines()))
    winners = load_winners() or old_winners()
    draw = min(last, max(winners)) + 1
    while True:
        found = parse_loto_page(read_page(PAGE_URL.format(draw)), draw)
        if found:
            winners[draw] = found[1]
            if draw > last:
                draws.append(found[0])
        elif draw > last:
            break  # not held yet
        draw += 1
    rows = parse_loto(as_csv(draws))
    LOTO_FILE.write_text(as_csv(draws))
    WINNERS_FILE.write_text(as_csv([winners[n] for n in sorted(winners)]))
    newest = rows[-1]
    print(f"Loto: {len(rows)} draws, the last one is {newest['draw']} on {newest['date']}. Winners: {len(winners)} draws")
    if (date.today() - newest["date"]).days > LONGEST_BREAK_DAYS:
        sys.exit("That is too long ago: either draws are suspended, or the sources are not updated any more.")
    return rows


def parse_next_jackpot(page: str) -> int | None:
    """The jackpot announced for the draw after this page's draw, or None when it is not there yet."""
    found = NEXT_JACKPOT.search(page)
    return int(found[1].replace(",", "")) or None if found else None


def collect_next_jackpot(last: int) -> None:
    jackpot = parse_next_jackpot(read_page(JACKPOT_URL.format(last)))
    if jackpot is None:
        print(f"Next jackpot: not announced yet for draw {last + 1}. Run this again later.")
        return
    NEXT_JACKPOT_FILE.write_text(as_csv([{"draw_number": last + 1, "jackpot": jackpot}]))
    print(f"Next jackpot: {jackpot:,} LBP in draw {last + 1}")


def parse_zeed(page: str, draw: int) -> tuple[str, str] | None:
    """(date, digits) from a Zeed page, or None when it has no result for this draw."""
    digits, day = ZEED_DIGITS.search(page), ZEED_DATE.search(page)
    if not digits or not day or int(digits[1]) != draw or int(day[1]) != draw:
        return None
    zeed = "".join(re.findall(r">(\d)<", digits[2]))
    return None if zeed == "00000" else (day[2], zeed)  # the site shows five zeros when it has no result


def read_zeed_page(draw: int) -> tuple[int, tuple[str, str] | None]:
    return draw, parse_zeed(read_page(ZEED_URL.format(draw)), draw)


def save_zeed(zeed: dict[int, tuple[str, str]]) -> None:
    with ZEED_FILE.open("w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["draw_number", "date", "zeed"])
        writer.writerows([n, *zeed[n]] for n in sorted(zeed))


def collect_zeed(loto: list[dict], max_pages: int) -> None:
    zeed = read_zeed_file()
    todo = [r["draw"] for r in reversed(loto) if r["draw"] >= FIRST_ZEED_DRAW and r["draw"] not in zeed][:max_pages]
    readers = ThreadPoolExecutor(READERS)
    try:
        for i, (draw, found) in enumerate(readers.map(read_zeed_page, todo), 1):
            if found or draw != loto[-1]["draw"]:  # the newest draw may just not be there yet: ask again next time
                zeed[draw] = found or ("", "")
            if i % 50 == 0:
                save_zeed(zeed)
                print(f"  {i} of {len(todo)} pages, now at draw {draw}", flush=True)
    finally:
        readers.shutdown(cancel_futures=True)
        save_zeed(zeed)
    results = [n for n, (_, digits) in zeed.items() if digits]
    print(f"Zeed: {len(results)} draws, from {min(results)} to {max(results)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pages", type=int, default=10_000, help="read at most this many Zeed pages")
    args = parser.parse_args()
    DATA.mkdir(exist_ok=True)  # not on GitHub, so a fresh copy of the project has none
    loto = collect_loto()
    collect_next_jackpot(loto[-1]["draw"])
    if args.pages:
        collect_zeed(loto, args.pages)
