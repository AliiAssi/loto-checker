"""Every idea about the next draw bets against a fair lottery.

    uv run bets.py

A sharper test than compare.py. Hundreds of players bet on every draw, each with one idea ("hot numbers",
"the last draw again", a neural network...) and one strength, from careful to bold. The odds are fair, so
if the draws are random nobody can expect to gain. I put in 1 LBP: half is never bet, and the rest is split
over all the players. If even one idea works, its money grows and grows and pulls mine up.

With random draws, my money has less than a 5% chance of ever reaching 20. The made-up lotteries show what
the bets do when the draws are random, and when 6 of the balls are heavier.
"""

from math import comb

import numpy as np
from joblib import Parallel, delayed

from crowd import load_past
from games import Game, loto, made_up
from models import FEATURES, RAW, TRAINED, WARM_UP, features, scores

STRENGTHS = np.array([-0.4, -0.2, -0.1, -0.05, -0.02, 0.02, 0.05, 0.1, 0.2, 0.4])


def ideas(game: Game) -> dict[str, np.ndarray]:
    """draws x 42 for each idea: the higher, the more it likes that number. Only earlier draws are used."""
    drawn, number = game.drawn, np.arange(1, 43)
    n = len(drawn)
    found = {name: column for name, column in zip(FEATURES, np.moveaxis(features(game)[:-1], 2, 0))}
    for half_life in (2, 5, 12, 30, 80, 200, 600):
        recent = np.zeros((n, 42))
        for t in range(1, n):
            recent[t] = recent[t - 1] * 0.5 ** (1 / half_life) + drawn[t - 1]
        found[f"recent, fading by half in {half_life} draws"] = recent
    for ago in range(3, 11):
        found[f"{ago} draws ago"] = np.vstack([np.zeros((ago, 42)), drawn[:-ago]])
    last = found["last draw"]
    found["next to the last draw"] = np.pad(last, ((0, 0), (1, 1)))[:, :-2] + np.pad(last, ((0, 0), (1, 1)))[:, 2:]
    found["mirror of the last draw"] = last[:, ::-1]
    found["hot now, cold before"] = found["last 25"] - found["so far"]
    found["overdue by 15 or more"] = found["draws since"] >= 15
    fixed = {"high numbers": number, "far from the middle": np.abs(number - 21.5), "odd": number % 2, "12 or lower": number <= 12}
    fixed |= {f"ends in {digit}": number % 10 == digit for digit in range(10)} | {"31 or lower": number <= 31}
    return found | {name: np.tile(liked, (n, 1)) for name, liked in fixed.items()}


def growth(idea: np.ndarray, drawn: np.ndarray) -> np.ndarray:
    """draws x strengths: how each bet changes a player's money (logarithm). A player spreads the money over all
    the tickets, more on those with numbers the idea likes. The fair odds pay 5,245,786 times the winning part."""
    idea = idea - idea.mean(axis=1, keepdims=True)
    liked = np.clip(idea / np.maximum(idea.std(axis=1, keepdims=True), 1e-9), -4, 4)
    lean = liked[:, None, :] * STRENGTHS[:, None]
    # The money on all tickets together, one ball at a time: sums[k] is over all choices of k balls.
    weight = np.exp(lean)
    sums = [np.ones(lean.shape[:2])] + [np.zeros(lean.shape[:2]) for _ in range(6)]
    for ball in range(42):
        for k in range(6, 0, -1):
            sums[k] += weight[..., ball] * sums[k - 1]
    return (lean * drawn[:, None, :]).sum(axis=2) - np.log(sums[6] / comb(42, 6))


def my_money(growths: np.ndarray) -> np.ndarray:
    """What my 1 LBP is worth after each draw."""
    return 0.5 + 0.5 * np.exp(growths.cumsum(axis=0)).mean(axis=1)


def play(game: Game, extra: dict[str, np.ndarray]) -> tuple[np.ndarray, int]:
    growths = np.hstack([growth(idea[WARM_UP:], game.drawn[WARM_UP:]) for idea in (ideas(game) | extra).values()])
    return my_money(growths), growths.shape[1]


def model_idea(game: Game, model: str) -> np.ndarray:
    p = np.clip(scores(game, model)[:-1], 1e-4, 1 - 1e-4)
    return np.vstack([np.zeros((WARM_UP, 42)), np.log(p / (1 - p))])


if __name__ == "__main__":
    real, seen = loto(), load_past().seen[:-1]
    trained = [*TRAINED, RAW]
    with Parallel(n_jobs=-2) as parallel:
        extra = dict(zip(trained, parallel(delayed(model_idea)(real, model) for model in trained)))
        extra |= {"last bonus": seen[:, 2], "day of the month": seen[:, 3], "month": seen[:, 4]}
        games = [real] + [made_up(f"Made-up, fair ({seed})", len(real.drawn), seed=seed) for seed in (1, 2, 3)]
        for heavier in (1.15, 1.2):
            games += [made_up(f"Made-up, 6 balls {heavier - 1:.0%} heavier ({seed})", len(real.drawn), heavier, seed) for seed in (1, 2, 3)]
        results = parallel(delayed(play)(game, extra if game is real else {}) for game in games)
    print(f"{results[0][1]} players, {len(results[0][0])} draws\n{'':38}{'1 LBP became':>14}{'at its highest':>18}")
    for game, (money, _) in zip(games, results):
        print(f"{game.name:38}{money[-1]:14,.2f}{money.max():18,.2f}")
