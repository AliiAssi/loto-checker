"""uv run pytest"""

import dataclasses

import numpy as np
import pytest

import data
from collect import parse_zeed
from data import load_zeed, parse_loto
from games import made_up
from models import MODELS, WARM_UP, features, scores, tickets

SMALL = made_up("small", 520)


@pytest.mark.parametrize("model", MODELS)
def test_no_model_sees_the_future(model):
    """Change everything from draw 400 on: what the model said up to draw 400 must stay the same."""
    changed = SMALL.drawn.copy()
    changed[400:] = made_up("other", 120, seed=9).drawn
    other = dataclasses.replace(SMALL, drawn=changed)
    known = slice(0, 400 - WARM_UP + 1)  # up to and including the forecast for draw 400 itself
    np.testing.assert_array_equal(scores(SMALL, model)[known], scores(other, model)[known])
    assert not np.array_equal(scores(SMALL, model)[known.stop :], scores(other, model)[known.stop :])


def test_features_on_a_tiny_example():
    game = dataclasses.replace(SMALL, drawn=SMALL.drawn[:3])
    f = features(game)
    ball = int(np.flatnonzero(game.drawn[0])[0])
    in_second, in_third = game.drawn[1][ball], game.drawn[2][ball]
    assert f.shape == (4, 42, 9)
    assert f[1, ball, 0] == 1  # came up in the only draw so far
    assert f[1, ball, 5] == 0  # no draws since then
    assert f[3, ball, 0] == pytest.approx((1 + in_second + in_third) / 3)
    assert f[2, ball, 6] == in_second and f[3, ball, 7] == in_second


def test_blind_luck_and_a_rigged_lottery_look_different():
    def average(game):
        chosen = tickets(game, scores(game, "Most drawn so far")[:-1])[:, 0]
        return np.take_along_axis(game.drawn[WARM_UP:], chosen, axis=1).sum(axis=1).mean()

    fair, rigged = made_up("fair", 2500, seed=3), made_up("rigged", 2500, boost=1.5, seed=3)
    error = fair.spread / 2200**0.5
    assert abs(average(fair) - fair.chance) < 4 * error
    assert average(rigged) > rigged.chance + 8 * error


def zeed_page(draw, digits, day="2014-05-29"):
    balls = " ".join(f'<div class="loto_no_r bbb{i}">{d}</div>' for i, d in enumerate(digits, 1))
    title = f'<div class="numbers_title">Zeed Winning Numbers <span class="draw_no">Zeed Draw {draw}</span></div>'
    return f"<h1>Zeed Draw {draw} on {day}</h1> {title} {balls}"


def test_reading_a_zeed_page():
    assert parse_zeed(zeed_page(1200, "05577"), 1200) == ("2014-05-29", "05577")
    assert parse_zeed(zeed_page(1200, "05577"), 1201) is None  # another draw's page
    assert parse_zeed(zeed_page(1200, "055"), 1200) is None
    assert parse_zeed(zeed_page(800, "00000"), 800) is None  # how the site shows "no result"
    assert parse_zeed("<html></html>", 1200) is None


def test_a_draw_showing_the_next_draws_zeed_is_dropped(tmp_path, monkeypatch):
    monkeypatch.setattr(data, "ZEED_FILE", tmp_path / "zeed.csv")
    lines = ["draw_number,date,zeed", "1,2020-01-02,11111", "2,2020-01-06,02345", "3,2020-01-09,02345", "4,,", "5,2020-01-16,33333"]
    data.ZEED_FILE.write_text("\n".join(lines))
    assert [(r["draw"], r["zeed"]) for r in load_zeed()] == [(1, "11111"), (3, "02345"), (5, "33333")]


def test_broken_loto_data_is_refused():
    header = "draw_number,date,weekday,n1,n2,n3,n4,n5,n6,bonus"
    rows = [f"{i},{2000 + i // 200}-01-01,Mon,{i % 7 + 1},10,20,30,40,41,42" for i in range(1, 2101)]
    assert len(parse_loto("\n".join([header, *rows]))) == 2100
    for bad in (
        rows[:100],  # incomplete
        [*rows[:-1], "2100,2010-01-01,Mon,1,10,20,30,40,41,43"],  # 43 is not a ball
        [*rows[:-1], "2100,2010-01-01,Mon,1,1,20,30,40,41,42"],  # the same ball twice
        [*rows[:-1], "2100,1999-01-01,Mon,1,10,20,30,40,41,42"],  # goes back in time
        [*rows[:-1], rows[-2].replace("2099,", "2100,")],  # an old result under a new number
    ):
        with pytest.raises(ValueError):
            parse_loto("\n".join([header, *bad]))
