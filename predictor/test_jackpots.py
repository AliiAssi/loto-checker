"""uv run pytest"""

import numpy as np
import pytest

import jackpots
from crowd import Past, load_past, odds
from jackpots import CARRIED, GOOD, GROWS_BY, History, Outlook, describe, level, next_outlook, work_back

PRICE, SOLD = 100_000, 700_000


def test_jackpots_are_worked_back_from_the_next_one_known():
    played, won = np.array([100, 200, 100, 300, 100]), np.array([0, 0, 90, 0, 0])
    assert work_back(played, won, 50) == pytest.approx([90 - 0.126 * 300, 90 - 0.126 * 100, 90, 50 - 0.126 * 200, 50 - 0.126 * 100, 50])
    assert np.isnan(work_back(played, won, np.nan)).tolist() == [False, False, False, True, True, True]  # not announced


def test_jackpots_match_what_the_results_site_showed_on_the_day():
    history = History(load_past(), None)
    shown = {980: 2.71e9, 1220: 3.94e9, 1640: 3.46e9, 2000: 3.56e9, 2180: 52.94e9, 2240: 71.45e9, 2300: 72.74e9}
    for draw, jackpot in shown.items():
        assert history.jackpot[:-1][history.draws == draw] == pytest.approx(jackpot, rel=0.12)


def made_up_lottery(draws: int, monkeypatch) -> tuple[History, np.ndarray]:
    """The official prize rules, with as many winners as luck gives. Returns the real jackpots too."""
    rng = np.random.default_rng(3)
    winners, real = {}, np.zeros(draws)
    jackpot, carried = 40e9, 0
    for t in range(draws):
        played = SOLD * PRICE
        jackpot += GROWS_BY * played
        six, five_bonus = rng.poisson(SOLD * odds(42, 6, 6, 6)), rng.poisson(SOLD * 6 * odds(42, 6, 6, 6))
        three = rng.poisson(SOLD * odds(42, 6, 6, 3))
        pool = 0.2025 * played - three * 4 * PRICE + carried
        winners[1000 + t] = {
            "six": six, "five_bonus": five_bonus, "five": 25, "four": 1300, "three": three,
            "six_pool": jackpot if six else 0, "five_bonus_pool": pool if five_bonus else 0,
            "five_pool": 0.045 * played, "four_pool": 0.045 * played, "three_prize": 4 * PRICE,
        }  # fmt: skip
        real[t] = jackpot
        carried = 0 if five_bonus else CARRIED * pool
        if six:
            jackpot = 40e9
    monkeypatch.setattr(jackpots, "load_winners", lambda: winners)
    past = Past(np.array(list(winners)), None, None, None, np.full(draws, float(SOLD)), None, np.full(draws, True))
    return History(past, jackpot + GROWS_BY * SOLD * PRICE), real


def test_the_forecast_is_what_a_made_up_lottery_really_pays(monkeypatch):
    history, real = made_up_lottery(40_000, monkeypatch)
    np.testing.assert_allclose(history.jackpot[:-1], real, rtol=1e-6)
    forecast, paid = history.forecast()[:-1], history.really_paid()
    for some in (forecast > 0, forecast < np.median(forecast), forecast >= np.quantile(forecast, 0.8)):
        error = paid[some].std() / np.sqrt(some.sum())
        assert forecast[some].mean() == pytest.approx(paid[some].mean(), abs=4 * error)
        assert error < 0.01


def test_says_which_jackpot_makes_a_good_draw(monkeypatch):
    past = load_past()
    asked = []
    monkeypatch.setattr(jackpots, "load_next_jackpot", lambda draw: asked.append(draw) or 121e9)
    now = next_outlook(past)
    assert asked == [past.draws[-1] + 1]
    monkeypatch.setattr(jackpots, "load_next_jackpot", lambda draw: now.good_from)
    assert next_outlook(past).pays_back == pytest.approx(GOOD)
    monkeypatch.setattr(jackpots, "load_next_jackpot", lambda draw: None)
    assert next_outlook(past) is None


def test_levels():
    assert [level(value) for value in (0.2, 0.299, 0.3, 0.449, 0.45, 0.9)] == ["weak", "weak", "usual", "usual", "good", "good"]
    assert describe(Outlook(121e9, 0.394, 160e9)) == (
        "Jackpot 121 billion LBP. A usual draw: a ticket pays back 39 of every 100 LBP on average, after tax."
        " It would be a good draw from about 160 billion."
    )
    assert "would be" not in describe(Outlook(200e9, 0.52, 160e9))
