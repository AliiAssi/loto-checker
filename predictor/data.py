"""The past draws, read from data/ and checked before any model sees them."""

import csv
import io
import re
from datetime import date
from pathlib import Path

DATA = Path(__file__).parent / "data"
LOTO_FILE = DATA / "loto.csv"
ZEED_FILE = DATA / "zeed.csv"
WINNERS_FILE = DATA / "winners.csv"
NEXT_JACKPOT_FILE = DATA / "next_jackpot.csv"


def parse_loto(text: str) -> list[dict]:
    """Loto rows, oldest first: draw, date, the 6 main numbers (sorted) and the bonus."""
    rows = [
        {
            "draw": int(r["draw_number"]),
            "date": date.fromisoformat(r["date"]),
            "main": sorted(int(r[f"n{i}"]) for i in range(1, 7)),
            "bonus": int(r["bonus"]),
        }
        for r in csv.DictReader(io.StringIO(text))
    ]
    rows.sort(key=lambda r: r["draw"])
    if len(rows) < 2000:
        raise ValueError(f"only {len(rows)} Loto draws: the file looks incomplete")
    for before, r in zip([None, *rows], rows):
        numbers = [*r["main"], r["bonus"]]
        if len(set(numbers)) != 7 or min(numbers) < 1 or max(numbers) > 42:
            raise ValueError(f"Loto draw {r['draw']} is not 7 different numbers from 1 to 42: {numbers}")
        # Two draws can share a day: 231 and 232 were both held on 20 February 2005.
        if before and (r["draw"] == before["draw"] or r["date"] < before["date"]):
            raise ValueError(f"Loto draw {r['draw']} ({r['date']}) is out of order after draw {before['draw']}")
        # The same six numbers twice in a row means a page showed an old result under a new draw number.
        if before and r["main"] == before["main"]:
            raise ValueError(f"Loto draw {r['draw']} repeats draw {before['draw']}")
    return rows


def load_loto() -> list[dict]:
    return parse_loto(LOTO_FILE.read_text())


def load_winners() -> dict[int, dict[str, int]]:
    """draw -> how many tickets won each prize, the money they shared (*_pool), and the prize each got for 3 right."""
    if not WINNERS_FILE.exists():
        return {}
    with WINNERS_FILE.open() as f:
        return {int(r["draw_number"]): {name: int(value) for name, value in r.items()} for r in csv.DictReader(f)}


def load_next_jackpot(draw: int) -> int | None:
    """The jackpot announced for this draw, or None when it was not announced yet."""
    if not NEXT_JACKPOT_FILE.exists():
        return None
    with NEXT_JACKPOT_FILE.open() as f:
        announced = {int(r["draw_number"]): int(r["jackpot"]) for r in csv.DictReader(f)}
    return announced.get(draw)


def read_zeed_file() -> dict[int, tuple[str, str]]:
    """Every Zeed page read so far: draw -> (date, digits). Digits are '' when the page had none."""
    if not ZEED_FILE.exists():
        return {}
    with ZEED_FILE.open() as f:
        return {int(r["draw_number"]): (r["date"], r["zeed"]) for r in csv.DictReader(f)}


def load_zeed() -> list[dict]:
    """Zeed rows, oldest first: draw, date and the 5 digits as a string (it can start with 0)."""
    rows = [
        {"draw": n, "date": date.fromisoformat(day), "zeed": zeed}
        for n, (day, zeed) in sorted(read_zeed_file().items())
        if zeed
    ]
    for before, r in zip([None, *rows], rows):
        if not re.fullmatch(r"\d{5}", r["zeed"]):
            raise ValueError(f"Zeed draw {r['draw']} is not 5 digits: {r['zeed']!r}")
        if before and r["date"] < before["date"]:
            raise ValueError(f"Zeed draw {r['draw']} ({r['date']}) is out of order after draw {before['draw']}")
    # The site shows a few draws (1626, 1707, 2191, 2401) with the next draw's number; the official site has
    # others. They must go: a model that copies the last draw would seem to know the future.
    return [r for r, after in zip(rows, [*rows[1:], None]) if not after or r["zeed"] != after["zeed"]]
