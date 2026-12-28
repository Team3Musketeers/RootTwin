"""The whole chain on one computer: simulated PLC, real OPC UA, connector, the agents under Node, and people who ask and answer over HTTP."""
import asyncio
import json
import shutil
import socket
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import pytest
import uvicorn
from fastapi import FastAPI
from fastapi.testclient import TestClient

pytest.importorskip("asyncua")
from roottwin import auth, live as module  # noqa: E402
from roottwin.enterprise.plc_sim import KINDS, Plant  # noqa: E402

needs_node = pytest.mark.skipif(not shutil.which("node") or not module.BRAIN.is_file(), reason="needs Node.js and frontend/dist-brain (npm run build:brain)")


def port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Server:
    """The live server in a thread, as `python -m roottwin.live --simulate` starts it."""

    def __init__(self, folder, plan, extra=(), factor=2400.0):
        self.live, self.stop, self.url = None, None, f"http://127.0.0.1:{port()}"
        app = FastAPI()
        app.include_router(module.router)
        app.include_router(module.standin)
        app.include_router(auth.router)

        @app.on_event("startup")
        async def up():
            module.live = self.live = module.Live({"pack": "config/plants/roottwin-line.json"}, folder)
            self.stop = asyncio.Event()
            self.task = asyncio.create_task(self.live.run(self.stop, dict(endpoint=f"opc.tcp://127.0.0.1:{port()}/plc/", factor=factor, plan=plan, beat=0.05, outbox="maintainx", mapping=dict(system="stand-in", base=f"{self.url}/standin", auth="none")), extra))

        @app.on_event("shutdown")
        async def down():
            self.stop.set()
            await self.task
            module.live = None
        self.srv = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=int(self.url.rsplit(":", 1)[1]), log_level="warning"))
        self.thread = threading.Thread(target=self.srv.run, daemon=True)

    def __enter__(self):
        self.thread.start()
        for _ in range(200):
            if self.live and self.live.brain and self.live.heard:
                return self
            time.sleep(0.05)
        raise AssertionError("the plant does not speak")

    def __exit__(self, *_):
        self.srv.should_exit = True
        self.thread.join(20)

    def states(self, seconds: float, cookies=None):
        """What a browser gets, as long as it looks."""
        end = time.time() + seconds
        with httpx.stream("GET", f"{self.url}/live/stream", timeout=15, cookies=cookies) as r:
            for line in r.iter_lines():
                if line.startswith("data: "):
                    m = json.loads(line[6:])
                    if m["k"] == "state":
                        yield m
                if time.time() > end:
                    return


@needs_node
def test_a_worn_bearing_is_found_over_opc_ua_and_swapped_before_it_breaks(tmp_path):
    with Server(tmp_path, [("PRS.bearing", "spall", 24.0, 420.0)], ("--autopilot",)) as s:
        first, rows = None, []
        for m in s.states(70):
            first, rows = first or m, m["agents"]["rows"]
            if rows:
                break
        assert first["after"] is None and first["world"]["t"] is not None
        assert rows and rows[0]["code"] == "BRG-SPALL" and rows[0]["right"] is True, [x["text"] for x in m["agents"]["log"]]
        assert m["world"]["failures"] == 0
        said = httpx.get(f"{s.url}/live/journal", params={"limit": 1000}).json()
        does = [e["a"]["do"] for e in said["entries"]]
        assert said["broken"] is None and "out:work" in does and any(e["a"].get("agent") == "Watcher" for e in said["entries"])
        order = next(e["a"] for e in said["entries"] if e["a"]["do"] == "out:work")
        sent = httpx.get(f"{s.url}/live/orders").json()                                  # and it has arrived in a maintenance system: our own stand-in
        *older, last = sent["rows"]                                                      # the plan may have changed on the way: then the older order is marked
        assert (last["state"], last["by"], last["hold"]) == ("sent", "autopilot", "") and last["remote"] and all(r["hold"] or r["state"] == "withdrawn" for r in older) and sent["connected"]
        assert module._there[last["ref"]]["title"] == order["title"] and any(e["a"]["do"] == "outbox" and e["a"]["state"] == "sent" for e in said["entries"])
        assert order["station"] == "PRS" and order["part"] == "bearing" and "Lock out first" in order["text"]
        assert httpx.get(f"{s.url}/live").json()["watching"] is True
    assert (tmp_path / "roottwin-line.state.json").is_file()                            # goes on here next time


@needs_node
def test_only_the_right_person_may_answer_and_a_dead_night_watch_comes_back(tmp_path, monkeypatch):
    monkeypatch.setattr(auth, "people", auth.People(tmp_path / "people.json"))
    monkeypatch.setattr(auth, "COST", 2 ** 10)
    with Server(tmp_path, []) as s, httpx.Client(base_url=s.url) as c:
        assert c.post("/live/act", json={"a": {"do": "ceiling", "value": 2}}).status_code == 200              # nobody entered: this computer may
        assert "no longer" in c.post("/live/act", json={"a": {"do": "approve", "case": 1, "option": "x"}}).json()["detail"]
        assert c.post("/live/hand", json={"do": "Trouble", "args": ["PRS.bearing", "nonsense", 20]}).json() == {"result": False}
        assert c.post("/live/hand", json={"do": "Format", "args": []}).status_code == 422
        assert c.post("/live/hand", json={"do": "Look", "args": ["PRS"]}).json() == {"result": ["", "", 0.0]}      # a healthy station: three answers, not one list
        assert c.post("/live/hand", json={"do": "Swap", "args": ["PRS.bearing"]}).json() == {"result": [False, 0.0, ""]}
        for h in ({"origin": "https://example.org"}, {"host": "example.org"}):                                  # another website in the same browser
            assert c.post("/live/act", json={"a": {"do": "ceiling", "value": 3}}, headers=h).status_code == 403
        auth.people.add("amal", "technician", "a long secret 1")
        assert c.get("/live/stream").status_code == 401 and c.post("/live/act", json={"a": {"do": "ceiling", "value": 3}}).status_code == 401
        c.post("/auth/login", json={"name": "amal", "password": "a long secret 1"})
        assert c.post("/live/act", json={"a": {"do": "ceiling", "value": 3}}).status_code == 403 and c.get("/live/journal").status_code == 403
        assert c.post("/live/act", json={"a": {"do": "send", "case": None, "who": "noor", "comp": 8, "tool": "pen"}}).status_code == 200
        entry = s.live.journal.entries[-1]
        assert entry["who"] == "amal" and entry["a"]["who"] == "amal"                                          # not in the name of a colleague
        s.live.brain.proc.kill()
        for _ in range(100):
            time.sleep(0.1)
            if s.live.brain.starts == 2 and s.live.brain.alive:
                break
        assert next(s.states(10, dict(c.cookies)))["agents"]["settings"]["ceiling"] == 2                                       # and remembers


def test_the_simulated_plant_is_a_plant_of_its_own():
    pack = json.loads((module.ROOT / "config/plants/roottwin-line.json").read_text(encoding="utf-8"))
    p = Plant(pack, seed=3)
    assert p.trouble("PRS.bearing", "spall", 20) and not p.trouble("PRS.motor", "spall", 20) and not p.trouble("PRS.bearing", "spall", 20)
    vib = next(s for s in pack["signals"] if s["tag"] == "PRS_BEARING_VIBRATION")
    for _ in range(600):
        p.step()
    early = p.reading(vib)
    while "PRS" not in p.down:
        p.step()
    assert early < 1.6 * vib["normal"] and p.wear["PRS.bearing"]["d"] == 1 and p.look("PRS")[0] == "PRS.bearing"
    worn, far, other = p.swap("PRS.bearing")
    assert worn and far == 1 and other == "" and p.able("PRS") and len(KINDS) == 20


def alone(tmp_path, **cfg):
    """A live plant without a plant: what it tells the night watch is written down."""
    x, said = module.Live({"pack": "config/plants/roottwin-line.json", **cfg}, tmp_path), []
    x.brain = SimpleNamespace(alive=True, say=lambda m: said.append(m) or True)
    return x, said


def test_a_wrong_clock_is_not_believed_on_a_real_plant(tmp_path):
    x, _ = alone(tmp_path)
    now, body = datetime.now(timezone.utc), lambda t: dict(ts=t if isinstance(t, str) else t.isoformat(), sensors={})
    fine = body(now - timedelta(seconds=40))
    assert x.on_time("PRS", fine) is fine and x.health()["clocks"] == {}
    for wrong in (now + timedelta(minutes=62), now.replace(year=2000, day=1), "2100-01-01T00:00:00Z", "yesterday"):                  # summer time, an empty battery, nonsense
        got = datetime.fromisoformat(x.on_time("PRS", body(wrong))["ts"]).timestamp()
        assert abs(got - time.time()) < 5
    assert list(x.health()["clocks"]) == ["PRS"] and [e["a"]["do"] for e in x.journal.entries] == ["clock"]                           # said once, not with every reading
    x.on_time("PRS", fine)
    assert x.health()["clocks"] == {}                                                                                              # somebody has set it
    assert alone(tmp_path / "b", trust_clocks=True)[0].on_time("PRS", body("2100-01-01T00:00:00Z"))["ts"].startswith("2100")


ORDER = dict(key="roottwin-line/ab12c/1/1/500", approvedBy="Lea", title="Swap the input bearing", text="Lock out first.", station="PRS", start="2026-12-28T14:00:00+01:00", end="2026-12-28T14:59:00+01:00", minutes=59, priority=2, down=False)


def test_first_the_deed_then_the_diary(tmp_path):
    from roottwin.enterprise.outbox import Outbox, load
    x, _ = alone(tmp_path)
    x.outbox = Outbox(tmp_path / "o.db", load("maintainx"))
    write, broken = x.journal.add, [True]

    def add(*a):
        if broken[0]:
            raise sqlite3.OperationalError("database or disk is full")
        return write(*a)
    x.journal.add = add
    x.hear(json.dumps(dict(k="out", do="work", order=ORDER)))
    x.hear(json.dumps(dict(k="out", do="hold", job=7, mark="ab12c", why="Lea has taken it back", station="PRS", part="bearing")))        # another job
    assert x.outbox.get(ORDER["key"])["state"] == "ready" and len(x.unwritten) == 2 and not x.journal.entries
    broken[0] = False
    x.hear(json.dumps(dict(k="out", do="hold", job=1, mark="ab12c", why="Lea has taken it back", station="PRS", part="bearing")))
    assert [e["a"]["do"] for e in x.journal.entries] == ["out:work", "out:hold", "out:hold"] and not x.unwritten and x.journal.broken() is None
    assert x.outbox.get(ORDER["key"])["state"] == "withdrawn"
    x.hear(json.dumps(dict(k="out", do="work", order={**ORDER, "title": "Another job under an old number"})))
    assert "could not be handed over" in x.health()["trouble"]


def test_speeds_go_out_one_after_the_other_and_a_no_is_heard(tmp_path):
    async def go():
        x, said = alone(tmp_path)
        machine, stop = [], asyncio.Event()

        async def write(station, v):
            await asyncio.sleep(0.05 if v == 1 else 0)                                   # the first one is slow: it must not arrive last
            if station == "CNC":
                raise TypeError("the node is a Int16, it cannot hold 0.7")
            machine.append(v)
        x.write_speed = write
        task = asyncio.create_task(x.turn(stop))
        for station, v in (("PRS", 1), ("PRS", 0.7), ("PRS", 7), ("CNC", 0.7)):
            x.hear(json.dumps(dict(k="out", do="speed", station=station, speed=v)))
        await asyncio.sleep(0.3)
        assert machine == [1.0, 0.7, 1.0] and said[-1]["a"] == dict(do="refused", station="CNC", why="TypeError: the node is a Int16, it cannot hold 0.7")
        stop.set()
        task.cancel()
    asyncio.run(go())


def test_what_may_be_sent_and_how_much(tmp_path, monkeypatch):
    x, said = alone(tmp_path)
    monkeypatch.setattr(auth, "people", auth.People(tmp_path / "people.json"))
    monkeypatch.setattr(module, "live", x)
    app = FastAPI()
    app.include_router(module.router)

    async def asgi(scope, receive, send):
        await app({**scope, "client": ("127.0.0.1", 1)}, receive, send)

    async def yes(a, who):
        said.append((a["do"], who))
    x.act = yes
    c = TestClient(asgi, base_url="http://127.0.0.1:8040")
    orders = [dict(id=f"{i:05}", customer="Car maker North", units=1100, dueHour=35 + i, latePerHour=0) for i in range(300)]
    assert c.post("/live/act", json={"a": {"do": "import", "anchor": 1, "orders": orders}}).status_code == 200 and said == [("import", "this computer")]
    assert x.journal.entries[-1]["a"]["orders"] == "300 rows"                             # not the whole list in the diary
    r = c.post("/live/act", json={"a": {"do": "import", "anchor": 1, "orders": orders * 20}})
    assert r.status_code == 413 and "400 kilobytes" in r.json()["detail"]
    assert c.post("/live/act", content=b'{"a": {"do": "ceiling", "value": 2, "x": "\\ud83d"}}').status_code == 422 and len(said) == 1       # half a character
    assert c.post("/live/act", json={"a": {"do": "refused", "station": "PRS", "why": "x"}}).status_code == 403                             # only the server itself says that


def test_nobody_says_yes_by_itself_on_a_real_plant(tmp_path):
    async def go():
        async with module.running(False, "x", autopilot=True):
            pass
    with pytest.raises(RuntimeError, match="autopilot|No plant"):
        asyncio.run(go())


@needs_node
def test_a_second_start_and_a_person_who_is_out(tmp_path, monkeypatch):
    monkeypatch.setattr(auth, "people", auth.People(tmp_path / "people.json"))
    monkeypatch.setattr(auth, "COST", 2 ** 10)
    monkeypatch.setattr(module, "AGAIN", 0.5)
    with Server(tmp_path, []) as s:
        first = [m["world"]["t"] for m in s.states(6)][-1]
    with Server(tmp_path, []) as s, httpx.Client(base_url=s.url) as c:                      # on the same folder: the simulated controller begins again at six in the morning
        fresh = [m["world"]["t"] for m in s.states(6) if m["after"] is not None]
        assert len(fresh) > 5 and fresh[-1] < first + 600 and fresh[-1] > fresh[0]
        auth.people.add("lea", "lead", "a long secret 2")
        auth.people.add("tom", "lead", "a long secret 3")
        c.post("/auth/login", json={"name": "tom", "password": "a long secret 3"})
        began = None
        for _ in s.states(12, dict(c.cookies)):
            if began is None:                                                               # tom sees the plant, and is removed by a second program
                began = time.time()
                auth.People(tmp_path / "people.json").remove("tom")
        assert began and time.time() - began < 8                                            # the stream ends by itself
        assert c.post("/live/act", json={"a": {"do": "decline", "case": 1, "why": "x"}}).status_code == 401
