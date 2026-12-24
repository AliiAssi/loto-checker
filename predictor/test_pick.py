"""uv run pytest"""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

import pick
from jackpots import Outlook

FIELDS = pick.message(2479, [2, 29, 30, 36, 37, 38], 100_000, Outlook(121e9, 0.394, 159.8e9))


def test_the_message_says_how_good_the_draw_is_once_the_jackpot_is_known():
    outlook = {"level": "usual", "paysBack": 39, "jackpotLbp": 121_000_000_000, "goodFromLbp": 159_800_000_000}
    assert FIELDS == {"drawNumber": 2479, "main": [2, 29, 30, 36, 37, 38], "priceLbp": 100_000, "outlook": outlook}
    assert "outlook" not in pick.message(2479, [2, 29, 30, 36, 37, 38], 100_000, None)


@pytest.fixture
def internet(monkeypatch):
    """Stands in for GitHub, which hands out the token, and for our API. `answer` is what the API says."""
    seen, answer = [], [200, {"sent": 1, "alreadySent": False}]

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):  # GitHub
            self.reply(200, {"value": "signed-by-github"})

        def do_POST(self):  # our API
            self.reply(*answer)

        def reply(self, status, body):
            sent = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            seen.append((self.path, self.headers["Authorization"], self.headers["User-Agent"], sent and json.loads(sent)))
            self.send_response(status)
            self.end_headers()
            self.wfile.write(json.dumps(body).encode())

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setenv("ACTIONS_ID_TOKEN_REQUEST_URL", f"{url}/token?api-version=2.0")
    monkeypatch.setenv("ACTIONS_ID_TOKEN_REQUEST_TOKEN", "for-github-only")
    monkeypatch.setenv("LOTO_API_URL", url)
    yield seen, answer
    server.shutdown()


def test_sends_with_the_token_github_signs(internet, capsys):
    seen, answer = internet
    pick.send(FIELDS)
    assert seen == [
        ("/token?api-version=2.0&audience=ticket-checker-api", "Bearer for-github-only", "loto-learning-project", b""),
        ("/automation/pick", "Bearer signed-by-github", "loto-learning-project", FIELDS),
    ]
    for answer[1] in ({"sent": 0, "alreadySent": True}, {"sent": 0, "alreadySent": False}):
        pick.send(FIELDS)
    said = capsys.readouterr().out.splitlines()
    assert said[:2] == ["Sent to 1 phone(s).", "Already sent for this draw."] and "no phone got it" in said[2]


def test_fails_loudly_when_the_api_refuses_it(internet):
    internet[1][:] = 400, {"error": {"message": "draw 2479 was already held"}}
    with pytest.raises(SystemExit, match="HTTP 400 .*already held"):
        pick.send(FIELDS)


def test_only_github_can_send(monkeypatch):
    monkeypatch.delenv("ACTIONS_ID_TOKEN_REQUEST_URL", raising=False)
    with pytest.raises(SystemExit, match="Run workflow"):
        pick.send(FIELDS)
