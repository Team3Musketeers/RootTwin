"""Shared shifts: one order for everybody, one clock, nothing lost, nothing accepted that is not an act. And the journal."""
import contextlib
import json
import socket
import threading
import time

import httpx
import pytest
import uvicorn
from fastapi import FastAPI

from roottwin.journal import Journal, lines
from roottwin.rooms import fault, rooms, router


@pytest.fixture(scope="module")
def server():
    app = FastAPI()
    app.include_router(router)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", lifespan="off"))
    threading.Thread(target=srv.run, daemon=True).start()
    while not srv.started:
        time.sleep(0.02)
    yield f"127.0.0.1:{port}"
    srv.should_exit = True


class Device:
    """A browser tab: listens to the stream, sends acts."""

    def __init__(self, base: str, code: str, lines):
        self.url, self.lines, self.seat = f"{base}/rooms/{code}", lines, ""

    def rx(self, kind=None) -> dict:
        for line in self.lines:
            if line.startswith("data: "):
                m = json.loads(line[6:])
                self.seat = m.get("seat", self.seat)
                if kind is None or m["t"] == kind:
                    return m
        raise AssertionError("the stream ended")

    def say(self, **m) -> httpx.Response:
        return httpx.post(self.url, json={"seat": self.seat, **m})


@contextlib.contextmanager
def join(server: str, code: str, headers=None, **q):
    with httpx.stream("GET", f"http://{server}/rooms/{code}/stream", params=q, headers=headers, timeout=5) as r:
        assert r.status_code == 200
        yield Device(f"http://{server}", code, r.iter_lines())


def test_two_devices_play_the_same_shift(server):
    r = httpx.post(f"http://{server}/rooms", json={"setup": {"scenario": "quiet-bearing"}}).json()
    code = r["code"].lower()
    assert len(code) == 4
    with join(server, code, name="Lea", key=r["key"]) as lead:
        hello = lead.rx("hello")
        assert hello["setup"] == {"scenario": "quiet-bearing"} and hello["acts"] == []
        assert lead.say(a={"do": "pace", "value": 16}).status_code == lead.say(a={"do": "run", "minutes": 5}).status_code == 200
        assert [lead.rx("act")["n"] for _ in range(2)] == [1, 2]
        with join(server, code, name="Amal") as tech:                               # comes later: gets everything from the start
            assert [x["a"]["do"] for x in tech.rx("hello")["acts"]] == ["pace", "run"]
            assert "clock" in tech.say(a={"do": "run", "minutes": 5}).json()["detail"]       # only one device gives the clock
            assert tech.say(a={"do": "check", "who": "amal", "comp": 8, "tool": "pen", "case": 1}).status_code == 200
            a, b = lead.rx("act"), tech.rx("act")
            assert a == b and a["who"] == "Amal" and a["n"] == 3
            assert tech.say(desk="manager").status_code == 200
            while [p["desk"] for p in lead.rx("people")["people"]] != ["lead", "manager"]:
                pass
        while len(lead.rx("people")["people"]) > 1:
            pass
    time.sleep(0.3)
    with join(server, code, name="Amal", headers={"last-event-id": "2"}) as again:   # the browser came back by itself: only what is missing
        h = again.rx("hello")
        assert h["setup"] is None and [x["n"] for x in h["acts"]] == [3]
        assert rooms[r["code"]].clock == h["you"]                                   # nobody else is there: this device gives the clock now


def test_no_room_and_no_nonsense(server):
    assert httpx.get(f"http://{server}/rooms/QQQQ/stream").status_code == 404
    assert httpx.post(f"http://{server}/rooms", content=b"[]").status_code == 422
    assert httpx.post(f"http://{server}/rooms", content=b"x" * 500_000).status_code == 413
    code = httpx.post(f"http://{server}/rooms", json={"setup": {}}).json()["code"]
    assert httpx.post(f"http://{server}/rooms/{code}", json={"seat": "guess", "a": {"do": "next"}}).status_code == 403
    assert httpx.post(f"http://{server}/rooms/{code}", content=b"nonsense").status_code == 403
    assert httpx.get(f"http://{server}/rooms").json()["phones"] is False
    assert fault({"do": "approve", "case": 1, "option": "stock|12|1"}) is None
    for bad in ({"do": "rm"}, {"do": "lock"}, {"do": "lock", "step": True}, {"do": "lock", "step": 1, "more": 1}, {"do": "decline", "case": 1, "why": "x" * 201}, ["run"], {"do": "pace", "value": float("nan")}):
        assert fault(bad), bad


def test_the_journal_shows_a_change(tmp_path):
    j = Journal(tmp_path / "a" / "plant.db")
    for i in range(5):
        j.add({"do": "read", "t": i}, "connector", "source")
    j.add({"do": "approve", "case": 1, "option": "x"}, "Lea", "lead")
    j.close()
    k = Journal(tmp_path / "a" / "plant.db")
    assert len(k) == 6 and k.broken() is None and [e["n"] for e in k.since(4)] == [5, 6]
    assert len(list(lines(k.entries))) == 1 and "Lea (lead)  approve" in next(lines(k.entries))
    k._db.execute("UPDATE journal SET who = 'Max' WHERE n = 6")
    k._db.commit()
    k.close()
    assert Journal(tmp_path / "a" / "plant.db").broken() == 6


def test_a_report_may_name_another_cause():
    assert fault({"do": "report", "worn": True}) is None and fault({"do": "report", "worn": True, "other": "Dragging brake"}) is None
    assert fault({"do": "report", "worn": True, "other": 5}) == "wrong other" and fault({"do": "report", "other": "x"}) == "wrong fields" and fault({"do": "skip", "other": "x"}) == "wrong fields"
