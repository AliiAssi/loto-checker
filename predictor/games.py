"""Loto and Zeed as tables of zeros and ones, plus made-up lotteries to test the models on.

Every game has the same shape, so one set of models can play them all. A "choice" is something
you can pick: one of the 42 balls in Loto, or one of the 10 digits in one of Zeed's 5 places.
"""

from dataclasses import dataclass

import numpy as np

from data import load_loto, load_zeed


@dataclass(frozen=True)
class Game:
    name: str
    drawn: np.ndarray  # one row per draw, one column per choice: 1 if it came up
    groups: int  # how many separate pools: 1 drum of balls, or 5 places
    picks: int  # how many are drawn, and picked, from each pool: 6 balls, or 1 digit
    small_win: str  # the smallest result that pays
    draw_numbers: tuple[int, ...] = ()

    @property
    def pool(self) -> int:
        return self.drawn.shape[1] // self.groups

    @property
    def chance(self) -> float:
        """How much of a ticket matches on average when it is picked blindly."""
        return self.groups * self.picks**2 / self.pool

    @property
    def spread(self) -> float:
        """How far one draw typically lands from that average (standard deviation)."""
        share = self.picks / self.pool
        return (self.groups * self.picks * share * (1 - share) * (self.pool - self.picks) / (self.pool - 1)) ** 0.5

    def won(self, matched: np.ndarray) -> np.ndarray:
        """Which draws paid something. `matched` is draws x groups x picks, true where a pick was right."""
        if self.groups == 1:
            return matched.sum(axis=(1, 2)) >= 3  # Loto: 3 numbers or more
        return matched[:, -2:, 0].all(axis=1)  # Zeed: the last 2 digits


def _table(chosen: np.ndarray, columns: int) -> np.ndarray:
    table = np.zeros((len(chosen), columns))
    np.put_along_axis(table, chosen, 1, axis=1)
    return table


def loto() -> Game:
    rows = load_loto()
    balls = np.array([r["main"] for r in rows]) - 1
    return Game("Loto", _table(balls, 42), 1, 6, "3+ numbers", tuple(r["draw"] for r in rows))


def zeed() -> Game:
    rows = load_zeed()
    digits = np.array([[int(d) for d in r["zeed"]] for r in rows])
    return Game("Zeed", _table(digits + 10 * np.arange(5), 50), 5, 1, "last 2 digits", tuple(r["draw"] for r in rows))


def made_up(name: str, draws: int, boost: float = 1.0, seed: int = 1) -> Game:
    """A simulated 6/42 lottery. With a boost of 1.2, balls 1 to 6 are 20% heavier than the rest."""
    weights = np.ones(42)
    weights[:6] = boost
    # Adding this kind of noise and keeping the top 6 is the same as drawing 6 weighted balls one by one.
    noise = np.random.default_rng(seed).gumbel(size=(draws, 42))
    balls = np.argsort(-(np.log(weights) + noise), axis=1)[:, :6]
    return Game(name, _table(balls, 42), 1, 6, "3+ numbers", tuple(range(1, draws + 1)))
