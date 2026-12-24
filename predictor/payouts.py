"""What the crowd model is worth, with the real winners and prizes of draws it was not tuned on.

    uv run payouts.py

A single ticket wins too rarely to judge. So for each draw this takes every ticket that had 4 or 5
numbers right, sees which group it belongs to, and pays it the prize of that day, shared with one
more winner. The model only knows the draws before.
"""

from itertools import combinations

import numpy as np
from joblib import Parallel, delayed

from crowd import PAID, Crowd, Past, learn, load_past, marked, odds, random_tickets
from data import load_winners

LEARNED_BY = 450  # the forecasts before this draw are still rough
TUNED_UP_TO = 2000  # the settings in crowd.py were chosen on draws up to here
GROUPS = ["any ticket", "all 31 or lower (birthdays)", "4 or more above 31", "the crowd's favourite 10%", "our best 1 in 1,000", "our best 1 in 10,000"]


def tickets_with(right: int, main: np.ndarray, bonus: int) -> np.ndarray:
    """Every ticket with exactly this many numbers right. With 5 right, those with the bonus win a bigger prize."""
    others = np.setdiff1d(np.arange(42), [*main, bonus] if right == 5 else main)
    hits, misses = np.array(list(combinations(main, right))), np.array(list(combinations(others, 6 - right)))
    return np.hstack([np.repeat(hits, len(misses), axis=0), np.tile(misses, (len(hits), 1))])


def count_winners(past: Past, weights: np.ndarray, t: int) -> list[list[int]]:
    """For the prizes with 4 and with 5 right: how many tickets of each group win it in draw t."""
    crowd = Crowd(weights[t], past.seen[t], past.sold[:t][past.usable[:t]][-1])
    some = marked(random_tickets(100_000, np.random.default_rng(t)))
    best, very_best = np.quantile(crowd.worth(some), [0.999, 0.9999])
    favourite = np.quantile(crowd.popularity(some), 0.9)
    counts = []
    for right in (4, 5):
        tickets = tickets_with(right, past.main[t], past.bonus[t])
        rows, high = marked(tickets), (tickets >= 31).sum(axis=1)
        worth = crowd.worth(rows)
        groups = [high >= 0, high == 0, high >= 4, crowd.popularity(rows) >= favourite, worth >= best, worth >= very_best]
        counts.append([int(group.sum()) for group in groups])
    return counts


def show_forecasts(past: Past, forecast: np.ndarray, test: np.ndarray) -> None:
    """How much of the ups and downs in the number of winners the model saw coming."""
    real = np.log((past.winners[test] + 0.5) / past.expected[test])
    wrong = ((real - np.log(forecast[test])) ** 2).sum(axis=0)
    three, four, five = 1 - wrong / ((real - real.mean(axis=0)) ** 2).sum(axis=0)
    print(f"Forecast of the winners, {len(test)} draws after draw {TUNED_UP_TO}. Share of the ups and downs seen coming:")
    print(f"  3 right {three:.0%}, 4 right {four:.0%}, 5 right {five:.0%}")


def show_jackpots(past: Past, weights: np.ndarray, draws: np.ndarray) -> None:
    """The model never learns from the jackpots, so they are a separate check of its popularity for single tickets."""
    winners = load_winners()
    won = np.array([winners[past.draws[t]]["six"] for t in draws])
    even = past.sold[draws] * odds(42, 6, 6, 6)
    drawn = marked(past.main)
    popularity = np.array(Parallel(-2)(delayed(lambda t: Crowd(weights[t], past.seen[t], 1).popularity(drawn[t : t + 1])[0])(t) for t in draws))
    print(f"\nJackpot winners, next to what evenly spread tickets would give ({won.sum()} winners in {len(draws)} draws):")
    for name, part in zip(["least", "2nd", "3rd", "4th", "most"], np.array_split(np.argsort(popularity), 5)):
        forecast = (popularity[part] * even[part]).sum() / even[part].sum()
        print(f"  {name:>5} popular fifth of the draws: forecast x{forecast:.2f}, real x{won[part].sum() / even[part].sum():.2f}")


def show_prizes(past: Past, weights: np.ndarray, test: np.ndarray) -> None:
    counts = np.array(Parallel(-2)(delayed(count_winners)(past, weights, t) for t in test))  # draws x prizes x groups
    # In ticket prices. One more winner shares it: our ticket was not really there.
    prize = np.stack([PAID["4"] * past.sold[test] / (past.winners[test, 1] + 1), PAID["5"] * past.sold[test] / (past.winners[test, 2] + 1)], axis=1)
    again = np.random.default_rng(0).integers(0, len(test), (2000, len(test)))  # other draws that could have come: the margin of error

    def average(draws) -> np.ndarray:
        return (counts[draws] * prize[draws][..., None]).sum(axis=-3) / np.maximum(counts[draws].sum(axis=-3), 1)

    paid, could_be = average(np.arange(len(test))), np.stack([average(draws) for draws in again])
    more, error = paid / paid[:, :1] - 1, (could_be / could_be[:, :, :1]).std(axis=0)
    print(f"\nAverage prize when a ticket wins, in ticket prices ({len(test)} draws):")
    print(f"  {'':30}{'4 right':>22}{'5 right':>26}")
    for i, group in enumerate(GROUPS):
        enough = counts[:, :, i].sum(axis=0) >= 30
        four, five = (f"{paid[j, i]:,.0f} ({more[j, i]:+.0%} ± {error[j, i]:.0%})" if enough[j] else "too few" for j in (0, 1))
        print(f"  {group:30}{four:>22}{five:>26}")


if __name__ == "__main__":
    past = load_past()
    forecast, weights = learn(past)
    usable = np.flatnonzero(past.usable)
    test = usable[past.draws[usable] > TUNED_UP_TO]
    show_forecasts(past, forecast, test)
    show_prizes(past, weights, test)
    show_jackpots(past, weights, usable[past.draws[usable] >= LEARNED_BY])
