"""How people pick their Loto numbers, learned from how many of them win.

Every ticket has the same chance, but most prizes are shared. When the numbers drawn are ones people
like, more of them win and each gets less. So the winners of each draw show how popular its numbers
were, and all the draws together show what people like: 7, their birthday, straight lines on the slip.

Tickets come from two groups. Some are filled by the machine and spread evenly over all the possible
tickets. The rest are filled by people, and every habit makes a ticket more or less popular with them:

    popularity = MACHINE + (1 - MACHINE) x exp(weight of each habit x how often it is on the ticket)

1 is the average: a ticket at 0.7 is played 30% less than most. Nobody publishes which tickets were
played, only how many had 3, 4 or 5 numbers right, so a habit is measured as its average over all the
tickets that match the draw that well.
"""

from dataclasses import dataclass, replace
from datetime import date, timedelta
from itertools import combinations
from math import comb

import numpy as np

from data import load_loto, load_winners

RIGHT = (3, 4, 5)  # numbers right: the prizes with enough winners to learn from

# Where 45 of every 100 LBP played go, over the years. The other 55 are not paid back.
PAID = {"3": 0.1089, "4": 0.045, "5": 0.045, "5 + bonus": 0.0936, "6": 0.1575}

# All the settings below were chosen on draws 450 to 2000. Later draws were kept to test the model.
MACHINE = 0.4  # the share of tickets filled by the machine
NOISE = np.array([0.025, 0.063, 0.18])  # what habits leave unexplained in the winners with 3, 4 and 5 right
NOISE_SHARED = 0.35  # how much of that is common to the three
ODD = 2.35  # a draw this many times further off than usual teaches less, so one freak cannot bend the model

# The paper slip has 10 numbers to a row: 1-10, 11-20, 21-30, 31-40, and only 41 and 42 in the last.
ROW, COLUMN = np.divmod(np.arange(42), 10)
PAIRS = np.array(list(combinations(range(42), 2)))
TRIPLES = np.array(list(combinations(range(42), 3)))


def _pair_kinds() -> np.ndarray:
    """Pairs x kinds, 0 or 1. A kind is one position of the 2nd number seen from the 1st, like "2 rows down"."""
    a, b = PAIRS.T
    positions = np.stack([ROW[b] - ROW[a], COLUMN[b] - COLUMN[a]], axis=1)
    kinds, kind = np.unique(positions, axis=0, return_inverse=True)
    corners = [(PAIRS == pair).all(axis=1) for pair in ((40, 41), (0, 41), (39, 40))]  # 41-42, 1-42, 40-41
    return np.column_stack([np.eye(len(kinds))[kind.ravel()], *corners])


def _shapes() -> dict[str, np.ndarray]:
    """Three numbers that people like to play together, or avoid. Other shapes made no difference."""
    number = TRIPLES + 1
    a, b, c = number.T
    step = np.where(b - a == c - b, b - a, 0)
    column = (COLUMN[TRIPLES] == COLUMN[TRIPLES[:, :1]]).all(axis=1)
    next_rows = (np.diff(ROW[TRIPLES], axis=1) == 1).all(axis=1)
    return {
        "3 in a column": step == 10,
        "3 in a column, with a gap": column & (step != 10),
        "3 on a diagonal": next_rows & np.isin(step, (9, 11)),
        "3 in a row": step == 1,
        "steps of 2": step == 2,
        "steps of 3, 4, 6 or 8": np.isin(step, (3, 4, 6, 8)),
        "multiples of 5": (number % 5 == 0).all(axis=1),
        "multiples of 7": (number % 7 == 0).all(axis=1),
        "all 12 or lower": c <= 12,
        "40, 41 and 42": a == 40,
    }


PAIR_KINDS = _pair_kinds()
SHAPES = _shapes()
_used = np.any(list(SHAPES.values()), axis=0)
SHAPE_KINDS = np.array(list(SHAPES.values()), dtype=float).T[_used]
SETS = {1: np.arange(42)[:, None], 2: PAIRS, 3: TRIPLES[_used]}  # every set of numbers that can carry a weight
THREE_OF_SIX = np.array(list(combinations(range(6), 3))).T

HABITS = {  # how many there are, how strong they tend to be, how far they drift between two draws
    "number": (42, 0.147, 0.0023),
    "pair": (len(PAIRS), 0.061, 0.00096),
    "pair position": (PAIR_KINDS.shape[1] - 3, 0.044, 0),
    "corner": (3, 3.2, 0),
    "shape": (len(SHAPES), 1.9, 0),
    "seen": (7, 0.044, 0),  # numbers that stand out before a draw, see seen_before()
    "copied": (2, 0.059, 0),  # two numbers together from the last draw, or from the one before
    "level": (3, 0.1, 0),  # one per prize: the average itself
}
_sizes, _strength, _drift = zip(*HABITS.values())
_ends = np.cumsum(_sizes)[:-1]


def odds(pool: int, special: int, taken: int, hits: int) -> float:
    """Take `taken` of `pool` balls. How often are exactly `hits` of the `special` ones among them?"""
    if hits > taken:
        return 0.0
    return comb(special, hits) * comb(pool - special, taken - hits) / comb(pool, taken)


def on_ticket(size: int, drawn: int, right: int) -> float:
    """How often a whole set of numbers, `drawn` of them drawn, is on a ticket with `right` numbers right."""
    return odds(6, drawn, right, drawn) * odds(36, size - drawn, 6 - right, size - drawn)


def on_rival(size: int, mine: int, right: int) -> float:
    """The same for the ticket of someone I share a prize with: we both have `right` numbers right.
    `mine` of the set's numbers are on my ticket."""
    return sum(
        odds(6, mine, right, a) * odds(36, size - mine, 6 - right, b) * on_ticket(size, a + b, right)
        for a in range(mine + 1)
        for b in range(size - mine + 1)
    )


def table(chance, right: int) -> dict[int, np.ndarray]:
    """chance() for every size of set and every count, minus its average over all tickets."""
    return {
        size: np.array([chance(size, k, right) for k in range(size + 1)]) - comb(42 - size, 6 - size) / comb(42, 6)
        for size in SETS
    }


WINNER = {right: table(on_ticket, right) for right in RIGHT}
RIVAL = {right: table(on_rival, right) for right in (4, 5)}
ITSELF = table(on_ticket, 6)  # 6 right is the ticket itself
ONE_SWAPPED = table(on_ticket, 5)  # tickets that share 5 numbers with it


@dataclass(frozen=True)
class Past:
    draws: np.ndarray  # draw numbers
    main: np.ndarray  # draws x 6, counted from 0
    bonus: np.ndarray
    seen: np.ndarray  # draws + 1 x 7 x 42, the last row for the next draw
    sold: np.ndarray  # tickets sold
    winners: np.ndarray  # draws x 3: tickets with 3, 4 and 5 right
    usable: np.ndarray  # false where the winners were not published, or cannot be right

    @property
    def expected(self) -> np.ndarray:
        """The winners there would be if every ticket were equally popular."""
        return self.sold[:, None] * np.array([odds(42, 6, 6, right) - (right == 5) * 6 / comb(42, 6) for right in RIGHT])


def next_draw_day(last: date) -> date:
    """The first Monday or Thursday after the last draw."""
    return next(day for day in (last + timedelta(i) for i in range(1, 8)) if day.weekday() in (0, 3))


def marked(numbers: np.ndarray) -> np.ndarray:
    """Tickets or draws as rows of 42 zeros and ones."""
    rows = np.zeros((len(numbers), 42), dtype=np.uint8)
    np.put_along_axis(rows, numbers, 1, axis=1)
    return rows


def seen_before(main: np.ndarray, bonus: np.ndarray, days: list[date]) -> np.ndarray:
    """What stands out to a player before each draw: draws + 1 x 7 x 42. Only earlier draws and the date are used."""
    n = len(main)
    drawn = np.vstack([np.zeros((2, 42)), marked(main)])
    last, before_last = drawn[1:], drawn[:-1]
    last_bonus = np.zeros((n + 1, 42))
    last_bonus[np.arange(1, n + 1), bonus] = 1
    day = np.arange(1, 43) == np.array([[d.day] for d in days])
    month = np.arange(1, 43) == np.array([[d.month] for d in days])
    held = np.maximum(np.arange(n + 1), 1)[:, None]
    how_often = (drawn[1:].cumsum(axis=0) - held / 7) / np.sqrt(held * 6 / 49)
    how_long_ago = np.zeros((n + 1, 42))
    for t in range(1, n + 1):
        how_long_ago[t] = np.where(last[t] == 1, 0, how_long_ago[t - 1] + 1)
    return np.stack([last, before_last, last_bonus, day, month, how_often, np.minimum(how_long_ago, 15) / 10], axis=1)


def load_past() -> Past:
    rows, winners = load_loto(), load_winners()
    main = np.array([r["main"] for r in rows]) - 1
    bonus = np.array([r["bonus"] for r in rows]) - 1
    days = [r["date"] for r in rows]
    found = [winners.get(r["draw"]) for r in rows]
    won = np.array([[w["three"], w["four"], w["five"]] if w else [0, 0, 0] for w in found])
    pools = np.array([[w["five_pool"], w["four_pool"], w["three_prize"]] if w else [0, 0, 4] for w in found], dtype=float)
    # Nobody publishes the sales, but the prize for 5 right is always the same share of them,
    # and the prize for 3 right is always the price of 4 tickets.
    sold = pools[:, 0] / (PAID["5"] * pools[:, 2] / 4)
    seen = seen_before(main, bonus, [*days, next_draw_day(days[-1])])
    past = Past(np.array([r["draw"] for r in rows]), main, bonus, seen, sold, won, sold > 0)
    # A few early draws shared the money differently, and a few published counts are plainly wrong.
    same_pools = np.abs(pools[:, 0] - pools[:, 1]) <= 0.001 * pools[:, 1]
    crowd = won[:, 0] / np.maximum(past.expected[:, 0], 1)
    return replace(past, usable=past.usable & same_pools & (crowd > 0.6) & (crowd < 1.6))


def habits(rows: np.ndarray, seen: np.ndarray, chances: dict[int, np.ndarray]) -> np.ndarray:
    """How often each habit is on a ticket, compared with the average ticket. One row per draw, one column per habit."""
    one, two, three = (chances[size][rows[:, sets].sum(axis=2)] for size, sets in SETS.items())
    copied = seen[:, :2][:, :, PAIRS].prod(axis=3)
    return np.hstack([
        one, two, two @ PAIR_KINDS, three @ SHAPE_KINDS,
        np.einsum("tki,ti->tk", seen, one), np.einsum("tki,ti->tk", copied, two),
    ])  # fmt: skip


def learn(past: Past) -> tuple[np.ndarray, np.ndarray]:
    """Take the draws in order: forecast the winners, see the real counts, adjust the weights. (A Kalman filter.)

    Returns the forecast popularity of the numbers drawn, draws x 3 prizes, and the weights: row t is what was
    known just before draw t, and the last row is what is known now.
    """
    rows = marked(past.main)
    x = np.stack([habits(rows, past.seen[:-1], WINNER[right]) for right in RIGHT], axis=1)
    level = np.broadcast_to(np.eye(3), (len(x), 3, 3))
    x = np.concatenate([x, level], axis=2)
    n, _, k = x.shape
    even = past.expected

    drift = np.diag(np.repeat(_drift, _sizes) ** 2)
    unsure = np.diag(np.repeat(_strength, _sizes) ** 2)  # how unsure we are of each weight, and of them together
    noise = np.outer(NOISE, NOISE) * np.where(np.eye(3) == 1, 1, NOISE_SHARED)
    weights, forecast = np.zeros((n + 1, k)), np.zeros((n, 3))
    for t in range(n):
        weights[t + 1] = weights[t]
        unsure += drift
        people = (1 - MACHINE) * np.exp(x[t] @ weights[t])
        forecast[t] = MACHINE + people
        if not past.usable[t]:
            continue
        expected = even[t] * forecast[t]
        gap = np.log((past.winners[t] + 0.5) / expected)
        slope = x[t] * (people / forecast[t])[:, None]  # what a little more of each weight does to the forecast
        pull = unsure @ slope.T
        luck = noise + np.diag(1 / expected)
        usual_gap = np.sqrt(np.diag(slope @ pull + luck))
        odd = max(np.abs(gap / usual_gap).max() / ODD, 1)
        gain = np.linalg.solve(slope @ pull + luck * odd**2, pull.T).T
        weights[t + 1] += gain @ gap
        unsure -= gain @ pull.T
    return forecast, weights


def random_tickets(count: int, rng: np.random.Generator) -> np.ndarray:
    return np.sort(np.argsort(rng.random((count, 42)), axis=1)[:, :6], axis=1)


def kept(others: np.ndarray | float) -> np.ndarray | float:
    """The share of a prize I keep, on average, when this many other winners are expected."""
    return (1 - np.exp(-others)) / others


class Crowd:
    """What people play in one draw, going by the weights known just before it."""

    def __init__(self, weights: np.ndarray, seen: np.ndarray, sold: float):
        part = dict(zip(HABITS, np.split(weights, _ends)))
        kinds = np.concatenate([part["pair position"], part["corner"]])
        pair = part["pair"] + PAIR_KINDS @ kinds + part["copied"] @ seen[:2][:, PAIRS].prod(axis=2)
        self.number = part["number"] + part["seen"] @ seen
        self.pair = np.zeros((42, 42))
        self.pair[PAIRS[:, 0], PAIRS[:, 1]] = pair
        self.pair += self.pair.T
        self.three = np.zeros((42, 42, 42))  # filled for a < b < c only
        self.three[tuple(SETS[3].T)] = SHAPE_KINDS @ part["shape"]
        self.three_by_pair = sum(self.three.sum(axis=i) for i in range(3))  # all the threes that hold a pair
        self.three_by_pair += self.three_by_pair.T
        self.level = dict(zip(RIGHT, part["level"]))
        self.sold = sold
        some = self._totals(marked(random_tickets(5_000, np.random.default_rng(0))))
        self.level[6] = -np.log(np.exp(self._taste(some, ITSELF)).mean())  # so that the average ticket is at 1

    def _totals(self, rows: np.ndarray) -> dict[int, np.ndarray]:
        """Tickets x 0, 1, 2...: the weight of all the sets that have that many of their numbers on the ticket."""
        x = rows.astype(float)
        one = x @ self.number
        two = ((x @ self.pair) * x).sum(axis=1) / 2
        half = x @ self.pair.sum(axis=0) - 2 * two  # pairs with only one number on the ticket
        numbers = np.nonzero(rows)[1].reshape(-1, 6)
        all_3 = self.three[tuple(numbers[:, i] for i in THREE_OF_SIX)].sum(axis=1)
        # Going over the pairs on the ticket meets a three with 2 of its numbers there once, and one with all 3 three
        # times. Going over the numbers meets it as often as it has numbers there.
        just_2 = ((x @ self.three_by_pair) * x).sum(axis=1) / 2 - 3 * all_3
        just_1 = x @ self.three_by_pair.sum(axis=0) / 2 - 2 * just_2 - 3 * all_3
        return {
            1: np.stack([self.number.sum() - one, one], axis=1),
            2: np.stack([self.pair.sum() / 2 - half - two, half, two], axis=1),
            3: np.stack([self.three.sum() - just_1 - just_2 - all_3, just_1, just_2, all_3], axis=1),
        }

    def _taste(self, totals: dict[int, np.ndarray], chances: dict[int, np.ndarray]) -> np.ndarray:
        return sum(totals[size] @ chances[size] for size in SETS)

    def _popularity(self, totals, chances, right: int) -> np.ndarray:
        return MACHINE + (1 - MACHINE) * np.exp(self._taste(totals, chances) + self.level[right])

    def popularity(self, rows: np.ndarray) -> np.ndarray:
        """How often each ticket is played. 1 is average."""
        return self._popularity(self._totals(rows), ITSELF, 6)

    def pays(self, rows: np.ndarray) -> dict[str, np.ndarray]:
        """How much each prize pays with each ticket, next to evenly popular tickets. 1.2 is 20% more."""
        totals = self._totals(rows)
        itself = self._popularity(totals, ITSELF, 6)
        # Six tickets win with 5 + bonus: mine, and the five that differ from it by one number.
        five_bonus = (itself + 5 * self._popularity(totals, ONE_SWAPPED, 5)) / 6
        usual = {"5 + bonus": self.sold * 6 / comb(42, 6), "6": self.sold / comb(42, 6)}
        return {
            "4": 1 / self._popularity(totals, RIVAL[4], 4),
            "5": 1 / self._popularity(totals, RIVAL[5], 5),
            "5 + bonus": kept(usual["5 + bonus"] * five_bonus) / kept(usual["5 + bonus"]),
            "6": kept(usual["6"] * itself) / kept(usual["6"]),
        }

    def worth(self, rows: np.ndarray) -> np.ndarray:
        """How good each ticket is next to others: what it pays back with an average jackpot, before tax. For what a
        ticket really pays back in one draw, see jackpots.py."""
        return PAID["3"] + sum(PAID[prize] * more for prize, more in self.pays(rows).items())
