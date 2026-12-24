"""Test every model on past draws it had not seen, next to blind luck.

    uv run compare.py

For each draw after the first 300, a model picks a ticket from the draws before it, and the
ticket is checked against what really came out. Two made-up lotteries go through the same test:
  fair     every ball is equal, so any "good" result there is luck. It shows how good luck looks.
  rigged   6 balls are 20% heavier. A test that could not catch this would prove nothing.
"""

import csv
import math
from pathlib import Path

import numpy as np
from joblib import Parallel, delayed

from games import Game, loto, made_up, zeed
from models import MODELS, RANDOM, WARM_UP, gives_probabilities, scores, tickets

RESULTS = Path(__file__).parent / "results.csv"


def test(game: Game, model: str) -> dict:
    actual = game.drawn[WARM_UP:]
    scored = scores(game, model)[:-1]  # the last row is the next draw: nothing to check it against yet
    chosen = tickets(game, scored)
    matched = np.take_along_axis(actual.reshape(len(actual), game.groups, game.pool), chosen, axis=2) == 1
    average = matched.sum(axis=(1, 2)).mean()
    # How often a blind picker would match at least this many over the same draws...
    z = (average - game.chance) / (game.spread / math.sqrt(len(actual)))
    one_blind_picker = 0.5 * math.erfc(z / math.sqrt(2))
    result = {
        "game": game.name,
        "model": model,
        "draws tested": len(actual),
        "matched per ticket": round(average, 3),
        "blind luck": round(game.chance, 3),
        "small wins %": round(100 * game.won(matched).mean(), 2),
        # ...and how often the best of 10 would. Try enough models and one of them always looks good,
        # so only a small number here (say, under 1) would mean a model knows something.
        "best of 10 blind pickers does as well %": round(100 * (1 - (1 - one_blind_picker) ** len(MODELS)), 1),
        "knows more than equal odds %": "",
    }
    if gives_probabilities(model):
        # Are the model's probabilities better than saying "every number is equally likely"? Below 0 is worse.
        p = np.clip(scored, 1e-6, 1 - 1e-6)
        share = game.picks / game.pool
        surprise = -(actual * np.log(p) + (1 - actual) * np.log(1 - p)).mean()
        equal = -(share * math.log(share) + (1 - share) * math.log(1 - share))
        result["knows more than equal odds %"] = round(100 * (1 - surprise / equal), 2)
    return result


def show(rows: list[dict]) -> None:
    first = rows[0]
    print(f"\n{first['game']}: {first['draws tested']} draws tested, blind luck matches {first['blind luck']} per ticket")
    print(f"  {'model':28}{'matched':>9}{'small wins':>12}{'luck does as well':>20}{'vs equal odds':>16}")
    for r in sorted(rows, key=lambda r: -r["matched per ticket"]):
        extra = r["knows more than equal odds %"]
        print(
            f"  {r['model']:28}{r['matched per ticket']:9.3f}{r['small wins %']:11.2f}%{r['best of 10 blind pickers does as well %']:19.1f}%"
            f"{'' if extra == '' else f'{extra:+15.2f}%'}"
        )


if __name__ == "__main__":
    real = [loto(), zeed()]
    draws = len(real[0].drawn)
    games = [*real, made_up("Made-up fair lottery", draws), made_up("Made-up rigged lottery", draws, boost=1.2)]
    jobs = [(game, model) for game in games for model in [*MODELS, RANDOM]]
    rows = Parallel(n_jobs=-2)(delayed(test)(game, model) for game, model in jobs)
    for game in games:
        show([r for r in rows if r["game"] == game.name])
    with RESULTS.open("w", newline="") as f:
        writer = csv.DictWriter(f, rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
