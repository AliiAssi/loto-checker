"""uv run pytest"""

import dataclasses
from datetime import date

import numpy as np
import pytest

import crowd
from bets import growth, my_money
from collect import parse_loto_page, parse_next_jackpot
from crowd import ITSELF, RIVAL, SETS, Crowd, Past, habits, learn, load_past, marked, next_draw_day, on_rival, on_ticket, random_tickets, seen_before
from payouts import tickets_with
from pick import BEST, best_tickets, pick

SOLD = 300_000


def made_up_past(draws: int, taste=lambda rows: np.ones(len(rows))) -> Past:
    """A lottery with a crowd we know: `taste` says how popular each ticket is with people. The winners are counted
    on real made-up tickets, not worked out with the model's own formulas."""
    rng = np.random.default_rng(5)
    main = random_tickets(draws, rng)
    bonus = np.array([rng.choice(np.setdiff1d(np.arange(42), m)) for m in main])
    choices = marked(random_tickets(400_000, rng))
    liked = taste(choices)
    by_people = choices[rng.choice(len(choices), int(SOLD * (1 - crowd.MACHINE)), p=liked / liked.sum())]
    by_machine = marked(random_tickets(SOLD - len(by_people), rng))
    drawn = marked(main).astype(np.float32).T
    right = np.vstack([part.astype(np.float32) @ drawn for part in (by_people, by_machine)]).astype(np.uint8)
    winners = np.stack([(right == k).sum(axis=0) for k in (3, 4, 5)], axis=1)
    winners[:, 2] = np.round(winners[:, 2] * 35 / 36)  # 1 in 36 of those with 5 right has the bonus too
    days = [date(2020, 1, 2)]
    while len(days) <= draws:
        days.append(next_draw_day(days[-1]))
    return Past(np.arange(1, draws + 1), main, bonus, seen_before(main, bonus, days), np.full(draws, float(SOLD)), winners, np.full(draws, True))


def loves_7_and_columns(rows):
    column = rows[:, [2, 12, 22]].all(axis=1)  # 3, 13 and 23: one of many columns
    return np.exp(0.8 * rows[:, 6] - 0.8 * rows[:, 39]) * np.where(column, 5, 1)


def test_chances_match_counting_every_ticket():
    main, bonus = np.array([0, 5, 9, 20, 30, 41]), 3
    for right in (3, 4):
        rows = marked(tickets_with(right, main, bonus))
        for numbers in ([5], [6], [0, 5], [0, 6], [6, 7], [0, 5, 9], [0, 5, 6], [0, 6, 7]):
            drawn = len(np.intersect1d(numbers, main))
            assert rows[:, numbers].all(axis=1).mean() == pytest.approx(on_ticket(len(numbers), drawn, right))


def test_chances_of_a_rival_match_counting_every_draw():
    ticket = np.array([0, 5, 9, 20, 30, 41])
    draws = tickets_with(4, ticket, 3)  # every draw in which my ticket has 4 right
    for numbers in ([5], [6], [0, 5], [0, 6], [6, 7], [0, 5, 6]):
        mine, size = len(np.intersect1d(numbers, ticket)), len(numbers)
        drawn = marked(draws)[:, numbers].sum(axis=1)
        assert np.mean([on_ticket(size, k, 4) for k in drawn]) == pytest.approx(on_rival(size, mine, 4))


def test_scoring_many_tickets_gives_the_same_as_the_habits():
    past = made_up_past(30)
    weights = np.random.default_rng(2).normal(0, 0.1, crowd.PAIR_KINDS.shape[1] + 42 + 861 + len(crowd.SHAPES) + 9 + 3)
    some, seen = marked(random_tickets(50, np.random.default_rng(3))), past.seen[20]
    fast = Crowd(weights, seen, SOLD)
    for chances in (ITSELF, RIVAL[4], RIVAL[5]):
        slow = habits(some, np.broadcast_to(seen, (50, *seen.shape)), chances) @ weights[:-3]
        np.testing.assert_allclose(fast._taste(fast._totals(some), chances), slow, atol=1e-9)


def test_forecasts_never_use_the_draw_itself_or_later_ones():
    past = made_up_past(120)
    other = dataclasses.replace(past, main=past.main.copy(), winners=past.winners.copy(), seen=past.seen.copy())
    other.winners[80:] = other.winners[80:][::-1] * 2  # what happens from the 81st draw on...
    other.main[81:] = other.main[81:][::-1]
    other.seen[81:] = other.seen[81:][::-1]
    one, two = learn(past), learn(other)
    np.testing.assert_array_equal(one[0][:81], two[0][:81])  # ...leaves the first 81 forecasts as they were
    np.testing.assert_array_equal(one[1][:81], two[1][:81])
    assert not np.array_equal(one[1][81], two[1][81])


def test_finds_the_habits_of_a_made_up_crowd():
    past = made_up_past(500, loves_7_and_columns)
    forecast, weights = learn(past)
    late = slice(300, 500)
    real = np.log(past.winners[late] / past.expected[late])
    left = real - np.log(forecast[late])
    assert (1 - left.var(axis=0) / real.var(axis=0))[:2].min() > 0.8  # sees most of the ups and downs coming

    next_draw = Crowd(weights[-1], past.seen[-1], SOLD)
    tickets = random_tickets(20_000, np.random.default_rng(1))
    rows = marked(tickets)
    popular = next_draw.popularity(rows)
    assert popular.mean() == pytest.approx(1, abs=0.05)
    assert popular[rows[:, 6] == 1].mean() > 1.3 and popular[rows[:, 39] == 1].mean() < 0.8
    best = marked(best_tickets(next_draw))
    assert len(best) == BEST and next_draw.popularity(best).max() < 0.8
    assert not best[:, 6].any() and best[:, 39].mean() > 0.5  # never 7, and often 40: nobody else plays it


def test_an_even_crowd_makes_all_tickets_about_equal():
    past = made_up_past(500)
    weights = learn(past)[1]
    popular = Crowd(weights[-1], past.seen[-1], SOLD).popularity(marked(random_tickets(20_000, np.random.default_rng(1))))
    assert popular.std() < 0.12


def test_a_pick_is_a_valid_ticket_and_repeatable():
    best = random_tickets(500, np.random.default_rng(1)).astype(np.uint8)
    numbers = pick(best, 101)
    assert len(set(numbers)) == 6 and numbers == sorted(numbers) and 1 <= numbers[0] and numbers[-1] <= 42
    assert numbers == pick(best, 101)
    assert numbers != pick(best, 102)


def test_sales_come_out_of_the_published_prizes():
    past = load_past()
    t = int(np.flatnonzero(past.draws == 2478)[0])
    assert round(past.sold[t]) == 684_706  # 4.5% of the sales was 3,081,177,009 LBP, at 100,000 LBP a ticket
    assert past.usable[t] and past.usable.mean() > 0.9
    assert not past.usable[past.draws == 459]  # its published count for 3 right cannot be true


def test_next_draw_day():
    assert next_draw_day(date(2026, 12, 24)) == date(2026, 12, 28)  # Thursday, then Monday
    assert next_draw_day(date(2026, 12, 21)) == date(2026, 12, 24)
    assert next_draw_day(date(2026, 12, 25)) == date(2026, 12, 28)  # a holiday had moved the draw to Friday


def loto_page(draw, three="18,203"):
    prizes = [("6 Good Numbers", "0", "0", "0"), ("5 Good Numbers + 1", "2", "3,292,048,250", "6,584,096,500")]
    prizes += [("5 Good Numbers", "19", "162,167,211", "3,081,177,009"), ("4 Good Numbers", "1,161", "2,653,899", "3,081,176,739")]
    prizes += [("3 Good Numbers", three, "400,000", "7,281,200,000")]
    lines = "".join(f"<tr><td>{name} + Loto Lebanon</td><td>{a}</td><td>{b}</td><td>{c}</td></tr>" for name, a, b, c in prizes)
    balls = "".join(f"<b>{ball}</b> " for ball in ("08", "22", "29", "30", "34", "35"))
    return f"<h1>Loto Lebanon {draw} on Thursday, Dec 24, 2026</h1><p>Loto Draw {draw} {balls} + <b>37</b></p><table>Distribution Winners{lines}</table>"


def test_reading_a_loto_page():
    draw, winners = parse_loto_page(loto_page(2478), 2478)
    assert list(draw.values()) == [2478, "2026-12-24", "Thu", 8, 22, 29, 30, 34, 35, 37]
    assert list(winners.values()) == [2478, 0, 2, 19, 1161, 18203, 0, 6584096500, 3081177009, 3081176739, 400000]
    assert parse_loto_page(loto_page(2478), 2479) is None  # another draw's page
    assert parse_loto_page(loto_page(2478, three="0"), 2478) is None  # drawn, but the winners are not counted yet
    assert parse_loto_page("<html></html>", 2478) is None


def test_reading_the_next_jackpot():
    page = "<br>Next <strong>Lotto Lebanon</strong> Estimated Jackpot <strong>$ {}</strong><br>Next <strong>Lotto Lebanon Zeed</strong> Estimated Jackpot <strong>$ 1600000000</strong>"
    assert parse_next_jackpot(page.format("121,000,000,000")) == 121_000_000_000
    assert parse_next_jackpot(page.format("0")) is None  # right after a draw, before it is announced
    assert parse_next_jackpot("<html></html>") is None


def test_the_bets_are_fair():
    """Over all the draws that could come, nobody gains or loses on average."""
    drawn = marked(random_tickets(40_000, np.random.default_rng(4)))
    idea = np.tile(np.arange(42) % 5, (len(drawn), 1))
    money = np.exp(growth(idea, drawn))
    np.testing.assert_allclose(money.mean(axis=0), 1, atol=5 * (money.std(axis=0) / 200).max())


def test_a_right_idea_makes_money():
    drawn = marked(np.sort(np.argsort(np.random.default_rng(6).gumbel(size=(400, 42)) + np.where(np.arange(42) < 6, 0.7, 0))[:, -6:]))
    right, wrong = np.tile(np.arange(42) < 6, (400, 1)), np.tile(np.arange(42) % 2, (400, 1))
    assert my_money(growth(right, drawn))[-1] > 1000
    assert my_money(growth(wrong, drawn))[-1] < 5


def test_every_set_of_numbers_is_counted_once():
    assert [len(sets) for sets in SETS.values()][:2] == [42, 861]
    assert len(np.unique(SETS[3], axis=0)) == len(SETS[3])
