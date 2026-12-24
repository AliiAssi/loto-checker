"""A ticket for the next draw that few other people play.

    uv run pick.py          print it
    uv run pick.py --send   also push it to the Loto Checker app (admins only)

No numbers are likelier than others (compare.py and bets.py looked hard), so this ticket wins exactly as
often as any other. But when it wins, fewer people share the prize: payouts.py shows how much that is worth.
What matters more is when to play: jackpots.py says how much a ticket pays back in the next draw.

Sending needs LOTO_API_URL and ADMIN_TOKEN in the environment. The API sends each draw once, so running
this again is harmless. Run collect.py first: a pick is only as new as the data.
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from itertools import chain, combinations
from math import comb

import numpy as np

from crowd import Crowd, Past, learn, load_past, marked
from jackpots import describe, level, next_outlook

TICKETS = comb(42, 6)
BEST = TICKETS // 10_000  # too close to call, so one of them is taken at random


def best_tickets(crowd: Crowd) -> np.ndarray:
    """Score every possible ticket, and keep the best 1 in 10,000."""
    tickets = np.fromiter(chain.from_iterable(combinations(range(42), 6)), np.uint8, TICKETS * 6).reshape(-1, 6)
    worth = np.concatenate([crowd.worth(marked(part)) for part in np.array_split(tickets, 100)])
    return tickets[np.argsort(-worth)[:BEST]]


def pick(best: np.ndarray, draw: int) -> list[int]:
    """The ticket for a draw. Asking again for the same draw gives the same ticket."""
    return (np.random.default_rng(draw).choice(best) + 1).tolist()


def crowd_of_next_draw(past: Past) -> Crowd:
    _, weights = learn(past)
    return Crowd(weights[-1], past.seen[-1], past.sold[past.usable][-1])


def send(message: dict) -> None:
    request = urllib.request.Request(
        os.environ["LOTO_API_URL"].rstrip("/") + "/admin/pick",
        data=json.dumps(message).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {os.environ['ADMIN_TOKEN']}"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            answer = json.load(response)
    except urllib.error.HTTPError as error:
        sys.exit(f"The API refused the pick: HTTP {error.code} {error.read().decode()[:300]}")
    if answer["alreadySent"]:
        print("Already sent for this draw.")
    elif answer["sent"]:
        print(f"Sent to {answer['sent']} phone(s).")
    else:
        sys.exit("No phone got it. On the phone, sign in to the app as the admin and turn notifications on.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--send", action="store_true", help="push the numbers to the app")
    args = parser.parse_args()
    past = load_past()
    draw = int(past.draws[-1]) + 1
    main = pick(best_tickets(crowd_of_next_draw(past)), draw)
    outlook = next_outlook(past)
    print(f"Draw {draw}: {' '.join(map(str, main))}")
    print("Same chance as any other ticket: 1 in 5,245,786. But few people play it, so it shares its prize with fewer.")
    print(describe(outlook) if outlook else "The jackpot is not announced yet, so there is no telling how good this draw is.")
    if args.send:
        message = {"drawNumber": draw, "main": main}
        if outlook:
            message["outlook"] = {"level": level(outlook.pays_back), "paysBack": round(outlook.pays_back * 100)}
        send(message)
