"""The models. Each one scores every choice for a draw, using only the draws before it.

The highest scores become the ticket. Three kinds, from simple to complex:
  counting   one idea people really use, like "pick the hot numbers"
  trained    learns from the past how much each of those ideas is worth
  raw        a neural network that sees the last 30 draws themselves and finds its own ideas
"""

import warnings

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.exceptions import ConvergenceWarning
from sklearn.linear_model import LogisticRegression
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from games import Game

WARM_UP = 300  # the first draws are only learned from, never tested on
REFIT_EVERY = 200  # a trained model starts over with all the draws so far after this many
LEARN_FROM = 100  # draws before this have too little history behind them to learn from
RAW_DRAWS = 30  # how far back the raw neural network looks

FEATURES = ["so far", "last 10", "last 25", "last 50", "last 100", "draws since", "last draw", "draw before", "follows"]


def features(game: Game) -> np.ndarray:
    """draws + 1 rows x choices x features. Row t describes draw t from the draws before it only.

    The extra last row is the next draw, the one nobody knows yet.
    """
    drawn = game.drawn
    n, k = drawn.shape
    share = game.picks / game.pool
    row = np.arange(n + 1)
    times = np.vstack([np.zeros(k), drawn.cumsum(axis=0)])  # times[t]: how often each came up before draw t

    def rate(window: int) -> np.ndarray:
        start = np.maximum(row - window, 0)
        return (times - times[start]) / np.maximum(row - start, 1)[:, None]

    since = np.zeros((n + 1, k))
    follows = np.full((n + 1, k), share)
    after = np.zeros((k, k))  # after[i, j]: how often j came up in the draw right after i did
    for t in range(1, n + 1):
        last = drawn[t - 1]
        since[t] = np.where(last == 1, 0, since[t - 1] + 1)
        if t > 1:
            after += np.outer(drawn[t - 2], last)
            seen = last @ times[t - 1]
            follows[t] = (last @ after + share) / (seen + 1)
    previous = np.vstack([np.zeros((2, k)), drawn])
    return np.stack(
        [rate(n + 1), rate(10), rate(25), rate(50), rate(100), since, previous[1:], previous[:-1], follows], axis=2
    )


COUNTING = {
    "Most drawn so far": lambda f: f[..., FEATURES.index("so far")],
    "Least drawn so far": lambda f: -f[..., FEATURES.index("so far")],
    "Hot in the last 50": lambda f: f[..., FEATURES.index("last 50")],
    "Most overdue": lambda f: f[..., FEATURES.index("draws since")],
    "Follows the last draw": lambda f: f[..., FEATURES.index("follows")],
}


def network(neurons: int, **training) -> MLPClassifier:
    """A small network. The settings were chosen on made-up lotteries, so the real draws stay a fair test."""
    return MLPClassifier((neurons,), alpha=10, learning_rate_init=0.005, random_state=0, **training)


TRAINED = {
    "Logistic regression": lambda: make_pipeline(StandardScaler(), LogisticRegression(alpha=10)),
    "Random forest": lambda: RandomForestClassifier(
        n_estimators=100, max_depth=6, min_samples_leaf=200, random_state=0, n_jobs=1
    ),
    "Boosted trees": lambda: HistGradientBoostingClassifier(
        max_iter=60, learning_rate=0.05, max_leaf_nodes=8, min_samples_leaf=200, random_state=0
    ),
    "Neural network": lambda: make_pipeline(StandardScaler(), network(16, batch_size=200, max_iter=20)),
}

RAW = "Neural network, raw draws"
RANDOM = "Random pick"
MODELS = [*COUNTING, *TRAINED, RAW]


def gives_probabilities(model: str) -> bool:
    return model in TRAINED or model == RAW


def scores(game: Game, model: str, first: int = WARM_UP) -> np.ndarray:
    """One row of scores for each draw from `first` up to and including the next one."""
    n, k = game.drawn.shape
    if model == RANDOM:
        return np.random.default_rng(0).random((n + 1 - first, k))
    if model in COUNTING:
        return COUNTING[model](features(game)[first:])

    raw = model == RAW
    if raw:
        x = np.stack([game.drawn[t - RAW_DRAWS : t].ravel() if t >= RAW_DRAWS else np.zeros(RAW_DRAWS * k) for t in range(n + 1)])
    else:
        x = features(game)
    rows = []
    for start in range(first, n + 1, REFIT_EVERY):
        end = min(start + REFIT_EVERY, n + 1)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", ConvergenceWarning)  # the networks stop early on purpose
            if raw:
                fitted = network(32, batch_size=50, max_iter=30).fit(x[LEARN_FROM:start], game.drawn[LEARN_FROM:start])
                rows.append(fitted.predict_proba(x[start:end]))
            else:
                fitted = TRAINED[model]().fit(x[LEARN_FROM:start].reshape(-1, len(FEATURES)), game.drawn[LEARN_FROM:start].ravel())
                rows.append(fitted.predict_proba(x[start:end].reshape(-1, len(FEATURES)))[:, 1].reshape(-1, k))
    return np.vstack(rows)


def tickets(game: Game, scored: np.ndarray) -> np.ndarray:
    """The best-scoring choices, as draws x groups x picks. Ties are broken at random."""
    pools = scored.reshape(len(scored), game.groups, game.pool)
    pools = pools + np.random.default_rng(1).random(pools.shape) * 1e-9
    return np.sort(np.argsort(-pools, axis=2)[..., : game.picks], axis=2)
