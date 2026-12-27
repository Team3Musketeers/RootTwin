"""The whole chain on one computer: simulated PLC, real OPC UA, connector, the agents under Node, and people who ask and answer over HTTP."""
import asyncio
import json
import shutil
import socket
import threading
import time

import httpx
import pytest
import uvicorn
from fastapi import FastAPI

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
