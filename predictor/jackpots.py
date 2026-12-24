"""Which draws pay back more. The numbers can't be known before a draw, but the jackpot can: it is announced.

    uv run jackpots.py

The small prizes come out of what people play in the same draw, so they are worth the same every time.
The jackpot grows until somebody wins it, while the ticket price and the chance of winning stay as they
are. So a ticket pays back much more, on average, when the jackpot is big. Nearly all of that extra is
the jackpot itself, which stays as hard to win as ever.

This prints a forecast made before each draw next to what players really got back. Everything is for an
average ticket, after tax, as a share of what was played.
"""

from dataclasses import dataclass
from math import comb

import numpy as np

from crowd import PAID, Past, kept, load_past
from data import load_next_jackpot, load_winners

TAX = 0.2  # on prizes above 10 ticket prices: all but the prize for 3 right
GROWS_BY = 0.126  # the share of the sales that goes into the jackpot shown; a little more is set aside to start the next one
CARRIED = 0.5  # the share of the prize for 5 right + bonus that goes to the next draw when nobody wins it
JACKPOT_ODDS = 1 / comb(42, 6)
FIVE_BONUS_ODDS = 6 * JACKPOT_ODDS

WEAK, GOOD = 0.30, 0.45  # below and from here on; most draws are in between
FIRST = 450  # the draws before are few, and shared the money differently


@dataclass(frozen=True)
class Outlook:
    """What can be said about the next draw before it is held."""

    jackpot: float
    pays_back: float
    good_from: float  # the jackpot it takes to make this a good draw


def level(pays_back: float) -> str:
    return "weak" if pays_back < WEAK else "good" if pays_back >= GOOD else "usual"


def last_known(values: np.ndarray) -> np.ndarray:
    """Fill each 0 with the value before it."""
    return values[np.maximum.accumulate(np.where(values > 0, np.arange(len(values)), 0))]


def work_back(played: np.ndarray, won: np.ndarray, announced: float) -> np.ndarray:
    """The jackpot of every draw, and of the next one. The past ones were only published when somebody won, but they
    grow by a fixed share of what is played, so the others follow from the next one that is known."""
    jackpot = np.append(won, announced).astype(float)
    played = np.append(played, played[-1])  # nobody knows what will be played in the next draw: say, the same again
    for t in reversed(range(len(won))):
        if not won[t]:
            jackpot[t] = max(jackpot[t + 1] - GROWS_BY * played[t + 1], 0)
    return jackpot


class History:
    """The money of every past draw, in LBP. `jackpot` and `carried` have one more value, for the next draw."""

    def __init__(self, past: Past, announced: float | None):
        winners = load_winners()
        names = next(iter(winners.values()))
        column = {n: np.array([winners.get(draw, {}).get(n, 0) for draw in past.draws], dtype=float) for n in names}
        self.draws, self.usable = past.draws, past.usable & (past.draws >= FIRST)
        self.price = last_known(column["three_prize"]) / 4
        self.played = last_known(past.sold) * self.price
        self.jackpot = work_back(self.played, column["six_pool"], np.nan if announced is None else announced)
        self.small_prizes = column["three"] * column["three_prize"]
        self.big_prizes = column["four_pool"] + column["five_pool"] + column["five_bonus_pool"]
        self.jackpot_paid = column["six_pool"]
        self.carried = np.zeros(len(past.draws) + 1)
        for t in range(len(past.draws)):
            if not column["five_bonus"][t]:  # it gets what the prizes for 3 right leave over
                pool = (PAID["3"] + PAID["5 + bonus"]) * self.played[t] - self.small_prizes[t] + self.carried[t]
                self.carried[t + 1] = CARRIED * max(pool, 0)  # below 0 only where the published counts are wrong

    def forecast(self) -> np.ndarray:
        """What a ticket pays back in every draw, and in the next one, going by what was known before it."""
        price = np.append(self.price, self.price[-1])
        sold = np.append(self.played[0], self.played) / np.append(self.price[0], self.price)  # in the draw before
        five_bonus = PAID["5 + bonus"] * sold + self.carried / price
        return PAID["3"] + (1 - TAX) * (
            PAID["4"] + PAID["5"]
            + five_bonus * FIVE_BONUS_ODDS * kept(sold * FIVE_BONUS_ODDS)
            + self.jackpot / price * JACKPOT_ODDS * kept(sold * JACKPOT_ODDS)
        )  # fmt: skip

    def really_paid(self, with_jackpot: bool = True) -> np.ndarray:
        """What all the players of a draw together got back."""
        taxed = self.big_prizes + with_jackpot * self.jackpot_paid
        return (self.small_prizes + (1 - TAX) * taxed) / self.played


def ticket_price(past: Past) -> int:
    return round(History(past, None).price[-1])


def next_outlook(past: Past) -> Outlook | None:
    """None when the next jackpot is not announced yet, or collect.py was not run since."""
    jackpot = load_next_jackpot(int(past.draws[-1]) + 1)
    if jackpot is None:
        return None
    history = History(past, jackpot)
    pays_back = history.forecast()[-1]
    sold = history.played[-1] / history.price[-1]
    per_lbp = (1 - TAX) * JACKPOT_ODDS * kept(sold * JACKPOT_ODDS) / history.price[-1]
    return Outlook(jackpot, pays_back, jackpot + (GOOD - pays_back) / per_lbp)


def describe(outlook: Outlook) -> str:
    text = f"Jackpot {outlook.jackpot / 1e9:,.0f} billion LBP. A {level(outlook.pays_back)} draw: "
    text += f"a ticket pays back {outlook.pays_back * 100:.0f} of every 100 LBP on average, after tax."
    if outlook.pays_back < GOOD:
        text += f" It would be a good draw from about {outlook.good_from / 1e9:,.0f} billion."
    return text


def show_history(history: History) -> None:
    forecast, paid = history.forecast()[:-1], history.really_paid()
    without = history.really_paid(with_jackpot=False)
    known = history.usable & ~np.isnan(forecast)
    levels = np.array([level(value) for value in forecast])
    rng = np.random.default_rng(0)
    print(f"Paid back of every 100 LBP played, after tax. {known.sum()} draws, {FIRST} to {history.draws[known][-1]}:")
    print(f"  {'':24}{'draws':>7}{'forecast':>11}{'really paid':>14}{'without the jackpot':>22}")
    names = {"weak": f"weak (below {WEAK * 100:.0f})", "usual": "usual", "good": f"good ({GOOD * 100:.0f} or more)"}
    for kind, name in names.items():
        group = np.flatnonzero(known & (levels == kind))
        error = paid[rng.choice(group, (2000, len(group)))].mean(axis=1).std()  # had other draws of this kind come up
        real = f"{paid[group].mean() * 100:.0f} ± {error * 100:.0f}"
        print(f"  {name:24}{len(group):>7}{forecast[group].mean() * 100:>11.0f}{real:>14}{without[group].mean() * 100:>22.0f}")
    everything = f"{paid[known].mean() * 100:.0f}"
    print(f"  {'all':24}{known.sum():>7}{forecast[known].mean() * 100:>11.0f}{everything:>14}{without[known].mean() * 100:>22.0f}")


if __name__ == "__main__":
    past = load_past()
    show_history(History(past, None))
    outlook = next_outlook(past)
    print(f"\nDraw {past.draws[-1] + 1}: {describe(outlook) if outlook else 'the jackpot is not announced yet.'}")
