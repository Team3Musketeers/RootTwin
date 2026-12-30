"""The voice of the agents: it may choose questions and put facts into words, it may not bring in a number."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace as N

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from roottwin import voice

FACTS = ["Input bearing: outer race spalling, 91 % sure, 12 % worn.", "Plan: In the night service, Day 2 02:00, costs about €2,300. Doing nothing: about €39,900.", "Likely to stop in 25 h, vibration 2.46 mm/s, limit 8 %."]


@pytest.fixture
def ask(monkeypatch):
    """A server with a model that answers what the test says. `ask.sent` is what the model was asked."""
    pytest.importorskip("anthropic")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    voice._asked.clear()
    voice._day.update(since=0.0, asked=0, others=0)
    monkeypatch.setattr(voice.auth, "here", lambda request: "x-far" not in request.headers)          # the test client has no address
    sent: list[dict] = []
    box = {"text": "{}", "stop": "end_turn"}

    def create(**k):
        sent.append(k)
        return N(stop_reason=box["stop"], content=[N(type="thinking", thinking=""), N(type="text", text=box["text"])])
    monkeypatch.setattr(voice, "_client", N(beta=N(messages=N(create=create))))
    app = FastAPI()
    app.include_router(voice.router)
    c = TestClient(app)

    def go(path, text, stop="end_turn", **body):
        box.update(text=text, stop=stop)
        return c.post(f"/voice/{path}", json={"question": "What if we wait?", "facts": FACTS, **body})
    go.sent, go.client = sent, c
    return go


@pytest.mark.parametrize("text, french, wrong", [
    ("The bearing is 12 % worn, and the swap costs about €2,300 instead of €39,900.", False, []),
    ("Le remplacement à J2 02:00 coûte environ 2 300 €, ne rien faire environ 39 900 €.", True, []),
    ("Vibration : 2,46 mm/s, arrêt probable dans 25 h, soit après 02:00.", True, []),
    ("Ne rien faire coûte €39,900.", True, []),                    # copied as it stands
    ("You save €37,600.", False, ["37600 €"]),                     # right, but nobody calculated it
    ("There is a 12 % risk, the limit is 2 %.", False, ["2 %"]),
    ("It costs 91 €.", False, ["91 €"]),                          # the number exists, but it is a share
    ("It stops at 03:00.", False, ["3:00"]),
    ("Waiting costs twice as much.", False, ["twice"]),
    ("Cela coûte la moitié.", True, ["moitié"]),
    ("Il s'arrête dans 24 h.", True, ["24 h"]),
    ("There is a twenty percent chance.", False, ["20 %"]),        # spelled out it is a number too
    ("Il s'arrête dans dix heures.", True, ["10 h"]),
    ("It will stop in 12 days.", False, ["12 days"]),              # 12 is a share here, not a number of days
    ("Le roulement neuf arrive avant 02:00.", True, []),           # "neuf" is new, not nine
])
def test_every_number_must_have_been_calculated(text, french, wrong):
    assert voice.invented(text, FACTS, "", french) == wrong


def test_the_number_somebody_asks_about_may_be_said_again():
    assert voice.invented("Waiting 6 hours is fine.", FACTS, "What if we wait 6 hours?") == []


def test_a_good_answer_is_said_and_an_invented_one_is_not(ask):
    r = ask("say", '{"answer": "Swap it at Day 2 02:00. That costs about €2,300, a breakdown about €39,900."}').json()
    assert r["text"].startswith("Swap it") and r["why"] is None
    r = ask("say", '{"answer": "It will cost you €50,000."}').json()
    assert r["text"] is None and "not calculated" in r["why"]
    assert ask("say", '{"answer": null}').json()["text"] is None


@pytest.mark.parametrize("stop", ["refusal", "max_tokens", "schema_enforcement_failed"])
def test_an_answer_that_was_cut_off_does_not_count(ask, stop):
    assert ask("say", '{"answer": "Swap it."}', stop=stop).json()["text"] is None
    assert ask("understand", '{"asks": [{"ask": "wait", "value": 24}]}', stop=stop).json()["asks"] is None


def test_it_chooses_only_questions_that_tested_code_can_answer(ask):
    r = ask("understand", '{"asks": [{"ask": "wait", "value": 24}, {"ask": "restart", "value": null}, {"ask": "who", "value": null}]}')
    assert r.json()["asks"] == [{"ask": "wait", "value": 24}, {"ask": "who", "value": None}]
    k = ask.sent[-1]
    assert k["model"] == voice.MODEL and "€2,300" in k["messages"][0]["content"] and "What if we wait?" in k["messages"][0]["content"]


def test_french_is_asked_for_in_french(ask):
    ask("say", '{"answer": null}', lang="fr")
    assert "in French" in ask.sent[-1]["system"]
    assert ask("say", "{}", lang="de").status_code == 422


def test_nobody_can_run_up_a_bill(ask):
    codes = [ask("say", '{"answer": null}').status_code for _ in range(voice.A_MINUTE + 1)]
    assert codes[-1] == 429 and set(codes[:-1]) == {200}


def test_another_device_gets_half_and_never_the_last_question(ask):
    far = [ask.client.post("/voice/say", json={"question": "Why?", "facts": []}, headers={"x-far": "1"}).status_code for _ in range(voice.A_MINUTE // 2 + 1)]
    assert far[-1] == 429 and set(far[:-1]) == {200}
    assert ask("say", '{"answer": null}').status_code == 200


@pytest.mark.parametrize("facts", [["x" * 601], ["x" * 500] * 25, ["x"] * 81])
def test_nobody_can_send_a_book(ask, facts):
    assert ask("say", '{"answer": null}', facts=facts).status_code == 422 and not ask.sent


def test_a_forgotten_page_cannot_ask_all_night(ask, monkeypatch):
    monkeypatch.setattr(voice, "A_DAY", 3)
    now = [1000.0]
    monkeypatch.setattr(voice.time, "monotonic", lambda: now[0])

    def later(minutes):
        now[0] += 60 * minutes
        return ask("say", '{"answer": null}').status_code
    assert [later(5) for _ in range(4)] == [200, 200, 200, 429]
    assert later(24 * 60) == 200


def test_who_may_not_look_at_the_plant_may_not_ask(ask, monkeypatch, tmp_path):
    from fastapi import Depends

    from roottwin import auth
    people = auth.People(tmp_path / "people.json")
    monkeypatch.setattr(auth, "people", people)
    monkeypatch.setattr(auth, "COST", 2 ** 10)
    app = FastAPI()
    app.include_router(voice.router, dependencies=[Depends(auth.looks)])
    app.include_router(auth.router)
    c, question = TestClient(app), {"question": "Why?", "facts": []}
    assert c.post("/voice/say", json=question).status_code == 200             # nobody has a login here: a guest may look, so a guest may ask
    people.add("lea", "lead", "a long secret 1")
    before = len(ask.sent)
    assert c.post("/voice/say", json=question).status_code == 401 and len(ask.sent) == before
    assert c.post("/auth/login", json={"name": "lea", "password": "a long secret 1"}).status_code == 200
    assert c.post("/voice/say", json=question).status_code == 200


def test_the_real_package_sends_what_the_model_expects(monkeypatch):
    """The SDK against a server that answers like the model: no network, no credentials."""
    pytest.importorskip("anthropic")
    got: list[dict] = []

    class Model(BaseHTTPRequestHandler):
        def do_POST(self):
            got.append({"path": self.path, "beta": self.headers["anthropic-beta"], **json.loads(self.rfile.read(int(self.headers["content-length"])))})
            answer = json.dumps({"id": "msg_1", "type": "message", "role": "assistant", "model": voice.MODEL, "content": [{"type": "text", "text": '{"answer": "It costs about €2,300."}'}], "stop_reason": "end_turn", "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1}}).encode()
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(answer)))
            self.end_headers()
            self.wfile.write(answer)

        def log_message(self, *_):
            pass
    server = ThreadingHTTPServer(("127.0.0.1", 0), Model)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    monkeypatch.setenv("ANTHROPIC_BASE_URL", f"http://127.0.0.1:{server.server_port}")
    monkeypatch.setattr(voice, "_client", None)
    voice._asked.clear()
    try:
        assert voice.say(voice.Told(question="What does it cost?", facts=FACTS), N(headers={}, client=None))["text"] == "It costs about €2,300."
    finally:
        server.shutdown()
    k = got[0]
    assert k["path"].startswith("/v1/messages") and "server-side-fallback-2026-07-01" in k["beta"] and k["fallbacks"] == "default"
    assert k["model"] == voice.MODEL and k["output_config"]["effort"] == "low" and k["output_config"]["format"]["type"] == "json_schema"
    assert not {"temperature", "top_p", "thinking"} & set(k)


def test_without_credentials_nothing_is_asked(monkeypatch):
    for v in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"):
        monkeypatch.delenv(v, raising=False)
    app = FastAPI()
    app.include_router(voice.router)
    c = TestClient(app)
    assert c.get("/voice").json() == {"on": False}
    assert c.post("/voice/say", json={"question": "Why?"}).status_code == 503


@pytest.mark.parametrize("program, words", [("live", ["--simulate"]), ("futures", ["--room"])])
def test_the_programs_that_people_start_have_a_voice(program, words, monkeypatch, tmp_path):
    """Both put their server together inside main(), where an import that was forgotten shows only when somebody starts them."""
    import importlib
    import sys

    import uvicorn
    from roottwin import auth
    monkeypatch.setattr(auth, "people", auth.People(tmp_path / "people.json"))
    module, started = importlib.import_module(f"roottwin.{program}"), []

    async def no_page(scope, receive, send):
        raise AssertionError("the pages are not part of this test")
    monkeypatch.setenv("ROOTTWIN_HOST", "")                                   # main() sets it: this puts it back afterwards
    monkeypatch.setattr("fastapi.staticfiles.StaticFiles", lambda **_: no_page)
    monkeypatch.setattr(module, "StaticFiles", lambda **_: no_page, raising=False)
    monkeypatch.setattr(module, "BRAIN", module.ROOT / "README.md", raising=False) if program == "live" else None
    monkeypatch.setattr(uvicorn, "run", lambda app, **_: started.append(app))
    monkeypatch.setattr(uvicorn, "Server", lambda config: N(run=lambda: started.append(config.app)))
    monkeypatch.setattr(sys, "argv", [program, *words])
    module.main()
    assert "on" in TestClient(started[0]).get("/voice").json()
