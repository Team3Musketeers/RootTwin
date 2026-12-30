"""The live control room: the agents on a real plant, day and night, whether a browser is open or not.

    python -m roottwin.live --simulate --open                  # everything on this computer, with a PLC that does not exist
    python -m roottwin.live                                    # block `live` of config/enterprise.yaml: a real plant

    PLC --OPC UA--> connector.py --> night watch (frontend/src/ops/live/brain.ts, under Node) --> every browser (?ops=live)
                                      state file, survives a restart        journal: who decided what, when, and why

    GET  /live           what is running, and who asks                       GET  /live/journal    the audit trail
    GET  /live/orders    work orders on their way to the maintenance system  POST /live/orders     {"key": ...}: try this one again
    GET  /live/stream    server-sent events: hello, state, said, hands       POST /live/act        {"a": {"do": "approve", ...}, "who": "amal"}
    POST /live/hand      {"do": "Swap", "args": ["PRS.bearing"]}: hands and bad luck, only with the simulated PLC

What the agents may never do: write to a controller. The one exception is a lower speed, if the plant names a node for it
(`speed_node`) and the plant manager has raised the ceiling to "Act within limits". Back up again only when a person says so. The PLC
keeps its own limits anyway. Whatever no program can do here (buy the spare, turn the machine down) becomes an errand on the page: the
agents count on it when somebody has said that it is done.
"""
from __future__ import annotations

import argparse
import asyncio
import itertools
import json
import logging
import os
import shutil
import subprocess
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

import yaml
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from roottwin import auth
from roottwin.journal import Journal
from roottwin.plant import load

log = logging.getLogger("roottwin.live")
ROOT = Path(__file__).resolve().parents[1]
DATA, BRAIN = ROOT / "data" / "live", ROOT / "frontend" / "dist-brain" / "brain.mjs"
router = APIRouter(prefix="/live")
PULSE, SKEW, AGAIN = 5.0, 120.0, 10.0                            # seconds between two signs of life for the pages; a clock that is further off is not believed; may this page still look?
HANDS = {"Lock", "Swap", "Probe", "Look", "NewSensor", "Trouble", "Creep", "Jump", "Pace"}


class Brain:
    """The agents as a child process: one line of JSON in, one line of JSON out. If it dies it starts again and goes on where it stopped."""

    def __init__(self, args: list[str], hear):
        node = shutil.which("node")
        if not node or not BRAIN.is_file():
            raise RuntimeError("The night watch needs Node.js 22 and its program: cd frontend, then npm run build:brain")
        self.args, self.hear, self.proc, self.closing, self.starts, self.loop = [node, str(BRAIN), *args], hear, None, False, 0, asyncio.get_running_loop()

    def start(self) -> None:
        if self.closing:
            return
        self.proc = subprocess.Popen(self.args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8", bufsize=1)
        self.starts += 1
        threading.Thread(target=self._read, args=(self.proc,), daemon=True).start()

    def _read(self, proc: subprocess.Popen) -> None:
        for line in proc.stdout:
            self.loop.call_soon_threadsafe(self.hear, line)
        if not self.closing:
            log.warning("the night watch stopped (code %s): starting it again", proc.wait())
            self.loop.call_soon_threadsafe(self.loop.call_later, min(30, 2 ** min(self.starts, 5) - 1), self.start)

    @property
    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def say(self, m: dict) -> bool:
        try:
            self.proc.stdin.write(json.dumps(m, separators=(",", ":")) + "\n")
            self.proc.stdin.flush()
            return True
        except (OSError, ValueError, AttributeError):
            return False                                     # it is starting again: a reading is lost, not the plant

    def stop(self) -> None:
        self.closing = True
        if self.proc:
            try:
                self.proc.stdin.close()                      # it saves its state when the line closes
                self.proc.wait(8)
            except (OSError, subprocess.TimeoutExpired):
                self.proc.kill()


class Live:
    """One plant: its source, its night watch, its journal, and everybody who looks."""

    def __init__(self, cfg: dict, folder: Path = DATA):
        self.cfg, self.pack = cfg, load(ROOT / cfg["pack"])
        self.id, self.folder = self.pack["id"], folder
        self.journal = Journal(folder / f"{self.id}.journal.db")
        self.brain: Brain | None = None
        self.eyes: dict[str, asyncio.Queue] = {}
        self.waiting: dict[str, asyncio.Future] = {}
        self.count = itertools.count(1)
        self.heard = 0.0                                     # when the plant spoke last (our clock)
        self.demo = None                                     # calls a method of the simulated PLC
        self.factor = 300.0                                  # how much faster than the clock on the wall it runs
        self.now = 0.0                                       # clock of the plant, seconds since 1970
        self.coming: list[tuple[float, str]] = []            # simulated plant: spares on their way, (when, which)
        self.write_speed = None                              # (station, speed): one after the other, see speeds()
        self.speeds: asyncio.Queue = asyncio.Queue()
        self.unwritten: list[tuple[dict, str, str]] = []     # entries for the journal that could not be written yet
        self.wrong_clocks: dict[str, int] = {}               # station -> minutes its clock is off
        self.trouble: str | None = None                      # what the night watch cannot do at the moment, in words
        self.outbox = None                                   # enterprise/outbox.py: work orders for the maintenance system of the company

    # ------------------------------------------------------------ the night watch speaks
    def hear(self, line: str) -> None:
        try:
            m = json.loads(line)
        except ValueError:
            return
        k = m.get("k")
        if k == "state":
            self.show(line, m.get("to"))
        elif k == "ack":
            f = self.waiting.pop(m["id"], None)
            if f and not f.done():
                f.set_result(m["why"])
        elif k == "said":
            for x in m["lines"]:
                if x["agent"] != "Person":                   # what people did is in the journal with their name already
                    self.note(dict(do="say", agent=x["agent"], station=x["station"], text=x["text"], plant_time=x["at"]), "agents", "agents")
        elif k == "out":
            try:                                             # first the deed, then the diary: a full disk must not swallow an approved order
                self.carry_out(m)
            except Exception as e:                           # noqa: BLE001
                log.exception("%s could not be carried out", m["do"])
                self.trouble = f"{dict(work='An approved work order', order='An order for a spare').get(m['do'], 'Something')} could not be handed over: {e}"
                self.show(json.dumps(dict(k="pulse", **self.health())))
                self.note(dict(do="failed", what=m["do"], why=f"{type(e).__name__}: {e}"), "server", "agents")
            self.note({**m, "do": f"out:{m['do']}"} if m["do"] != "work" else dict(do="out:work", **m["order"]), "agents", "agents")
        elif k == "ready" and self.demo:                     # the first morning went by quickly, from now on people can follow
            asyncio.ensure_future(self.demo("Pace", self.factor))
        elif k == "hands" and self.demo:
            asyncio.ensure_future(self.hands(m))
        elif k == "log":
            log.info("night watch: %s", m["text"])
        elif k == "trouble":
            self.trouble = m["text"]
            self.show(json.dumps(dict(k="pulse", **self.health())))
            if self.trouble:
                log.error("night watch: %s", self.trouble)

    def carry_out(self, m: dict) -> None:
        if m["do"] == "speed" and self.write_speed:
            self.speeds.put_nowait((m["station"], m["speed"]))
        if m["do"] == "order" and self.demo:                 # its store: the part comes when the plant file says
            self.coming.append((self.now + 3600 * m["hours"], m["part"]))
        if not self.outbox or m["do"] not in ("work", "hold", "cause"):
            return
        if m["do"] == "work":                                # the number of an order: plant / mark of this state / case / job / start
            case = m["order"]["key"].rsplit("/", 2)[0]       # a newer plan for the same case replaces the older one
            self.outbox.put(m["order"], [r["key"] for r in self.outbox.all() if r["key"].rsplit("/", 2)[0] == case])
        else:                                                # what has left the building only a person can take back or change
            for r in self.outbox.all():
                part = r["key"].split("/")
                if (part[1], part[3]) == (m["mark"], str(m["job"])):
                    if m["do"] == "hold":
                        self.outbox.hold(r["key"], f"{m['why']}: stop it there too")
                    else:
                        self.outbox.amend(r["key"], m["cause"].lower())
        self.show(self.orders())

    def note(self, a: dict, who: str, role: str) -> None:
        """Into the journal, in this order. What cannot be written now (a full disk) waits here and is tried again with the next entry."""
        self.unwritten.append(({x: v for x, v in a.items() if x != "k"}, who, role))
        while self.unwritten:
            try:
                self.journal.add(*self.unwritten[0])
            except Exception as e:                           # noqa: BLE001
                log.error("the journal cannot be written, %d entries wait: %s", len(self.unwritten), e)
                return
            self.unwritten.pop(0)

    def show(self, line: str, to: str | None = None) -> None:
        for name, q in list(self.eyes.items()):
            if to in (None, name):
                if q.full():                                 # too slow: start again from the whole picture instead of a gap
                    while not q.empty():
                        q.get_nowait()
                    q.put_nowait(self.orders())
                    self.brain.say(dict(k="sync", id=name))
                else:
                    q.put_nowait(line)

    def orders(self) -> str:
        """The work orders as one line for the browsers."""
        rows = [] if self.outbox is None else [{**{k: r[k] for k in ("key", "ref", "state", "remote", "why", "system", "tested")}, "title": r["body"]["title"], "start": r["body"]["start"], "by": r["body"]["approvedBy"], "hold": r["hold"]} for r in self.outbox.all()[-20:]]
        return json.dumps(dict(k="orders", rows=rows, connected=self.outbox is not None))

    async def deliver(self, stop: asyncio.Event) -> None:
        """Sends what waits in the outbox, in a thread: a slow maintenance system must not hold up the plant."""
        while not stop.is_set():
            try:
                if await asyncio.to_thread(self.outbox.work):
                    self.show(self.orders())
            except Exception as e:                           # noqa: BLE001 - whatever it is, the next order must still find somebody at work
                log.warning("work orders wait: %s: %s", type(e).__name__, e)
                await asyncio.sleep(8)
            await asyncio.sleep(2)

    async def turn(self, stop: asyncio.Event) -> None:
        """Speeds for the controller, one after the other: the last word is the one that counts."""
        while not stop.is_set():
            try:
                station, v = await asyncio.wait_for(self.speeds.get(), 1)
            except asyncio.TimeoutError:
                continue
            try:
                await self.write_speed(station, max(0.5, min(1.0, float(v))))
            except Exception as e:                           # noqa: BLE001 - the plant goes on without it, and a person has to turn the machine by hand
                why = f"{type(e).__name__}: {e}"[:200]
                self.note(dict(do="failed", what=f"speed of {station}", why=why), "server", "agents")
                await self.act(dict(do="refused", station=station, why=why), "server")

    async def pulse(self, stop: asyncio.Event) -> None:
        """A sign of life for every page: do the agents run, and when did the plant speak last?"""
        while not stop.is_set():
            self.show(json.dumps(dict(k="pulse", **self.health())))
            await asyncio.sleep(PULSE)

    def health(self) -> dict:
        return dict(watching=bool(self.brain and self.brain.alive), silent=round(time.time() - self.heard, 1) if self.heard else None, clocks=self.wrong_clocks, trouble=self.trouble)

    def on_time(self, station: str, body: dict) -> dict:
        """The right time of a reading from a real plant. A controller whose clock is wrong (a dead battery, summer time) would make the
        agents deaf: further off than two minutes it is not believed, the clock of this computer counts, and people are told."""
        if self.demo or self.cfg.get("trust_clocks"):
            return body
        try:
            off = datetime.fromisoformat(str(body["ts"])).timestamp() - time.time()
        except (KeyError, ValueError):
            off = float("inf")
        if abs(off) <= SKEW:
            self.wrong_clocks.pop(station, None)
            return body
        if station not in self.wrong_clocks:
            log.warning("the clock of %s is wrong by %s: the time of this computer counts", station, f"{off / 60:.0f} minutes" if off != float("inf") else "an unknown time")
            self.note(dict(do="clock", station=station, minutes=round(off / 60) if off != float("inf") else None), "server", "agents")
        self.wrong_clocks[station] = round(off / 60) if off != float("inf") else 0
        return {**body, "ts": datetime.now().astimezone().isoformat()}

    async def act(self, a: dict, who: str) -> str | None:
        """Null: done. A sentence: why not."""
        key, f = f"a{next(self.count)}", asyncio.get_running_loop().create_future()
        self.waiting[key] = f
        if not self.brain.say(dict(k="act", id=key, who=who, a=a)):
            self.waiting.pop(key, None)
            return "The night watch is starting again. Try once more."
        try:
            return await asyncio.wait_for(f, 30)
        except asyncio.TimeoutError:
            self.waiting.pop(key, None)
            return "The night watch does not answer."

    async def hands(self, m: dict) -> None:
        """For a stand without people (--autopilot): the hands that the agents ask for, at the simulated machine."""
        who = m.get("who") or "autopilot"
        if m["do"] == "probe" and m["open"]:
            part, text, far = await self.demo("Look", m["station"])
            keys = [f"{s['id']}.{d['id']}" for s in self.pack["stations"] for d in s["drive"]]
            await self.act(dict(do="explain", task=m["task"], comp=keys.index(part), name=text, worn=far) if part else dict(do="settle", task=m["task"], what=text), who) if part or text else await self.act(dict(do="answer", task=m["task"], positive=False), who)
        elif m["do"] == "probe":
            await self.act(dict(do="answer", task=m["task"], positive=await self.demo("Probe", m["comp"], m["tool"])), who)
        elif m["do"] == "lock":
            await self.demo("Lock", m["comp"])
        elif m["do"] == "swap":
            worn, far, other = await self.demo("Swap", m["comp"])
            await self.act(dict(do="finish", job=m["job"], worn=worn, other=other, far=round(far, 2)), who)
        elif m["do"] == "sensor":
            await self.act(dict(do="sensor", case=m["case"], bad=await self.demo("NewSensor", m["tag"])), who)

    # ------------------------------------------------------------ everything together
    async def run(self, stop: asyncio.Event, simulate: dict | None = None, extra: tuple[str, ...] = ()) -> None:
        from roottwin.enterprise.connector import Readings, poll_opcua, rows
        source, readings, changed, tasks, client = dict(self.cfg.get("opcua") or {}), Readings(), asyncio.Event(), [], None
        box = (simulate or {}).get("outbox") or self.cfg.get("outbox")
        if box:
            from roottwin.enterprise.outbox import Outbox, load as mapping
            loop = asyncio.get_running_loop()
            self.folder.mkdir(parents=True, exist_ok=True)
            self.outbox = Outbox(self.folder / f"{self.id}.outbox.db", {**mapping(box), **(simulate or {}).get("mapping", {})}, tell=lambda e: loop.call_soon_threadsafe(self.note, e, "outbox", "agents"))
            tasks.append(asyncio.create_task(self.deliver(stop)))
        turns = bool(self.cfg.get("speed_node") and source.get("endpoint"))
        if self.cfg.get("speed_node") and not turns:
            log.warning("speed_node is ignored: it needs the block opcua. People turn the machines.")
        can = "store,speed" if simulate is not None else "speed" if turns else ""
        self.brain = Brain(["--pack", str(ROOT / self.cfg["pack"]), "--file", str(self.folder / f"{self.id}.state.json"), "--can", can, *extra], self.hear)
        tasks += [asyncio.create_task(self.pulse(stop)), asyncio.create_task(self.turn(stop))]
        try:
            if simulate is not None:
                from asyncua import Client, ua
                from roottwin.enterprise.plc_sim import NS, serve
                ready = asyncio.Event()
                beat = simulate.get("beat", 0.2)
                source = dict(endpoint=simulate["endpoint"], prefix="ns=2;s=", period_s=beat)
                tasks.append(asyncio.create_task(serve(self.pack, simulate["endpoint"], simulate.get("factor", 300), seed=simulate.get("seed", 11), plan=simulate.get("plan", ()), begin=simulate.get("begin"), beat=beat, stop=stop, ready=ready)))
                await asyncio.wait_for(ready.wait(), 30)
                client = Client(simulate["endpoint"])
                await client.connect()
                idx = await client.get_namespace_index(NS)
                demo = client.get_node(ua.NodeId("Demo", idx))
                self.demo = lambda do, *args: demo.call_method(ua.NodeId(f"Demo.{do}", idx), *[float(a) if isinstance(a, int) and not isinstance(a, bool) else a for a in args])

                async def speed(station, v):
                    await client.get_node(ua.NodeId(f"{station}.SpeedSetpoint", idx)).write_value(float(v))
                self.write_speed = speed
                self.factor = simulate.get("factor", 300.0)
                await self.demo("Pace", max(self.factor, 1500.0))
            elif turns:
                self.write_speed = self._speed
            self.brain.start()
            if source.get("endpoint"):
                source["map"] = [{**r, "node": f"{source.get('prefix', 'ns=2;s=')}{r['tag']}"} for r in rows(self.pack)]
                tasks.append(asyncio.create_task(poll_opcua(source, readings, stop, changed)))
            listener = self._listen(changed, readings) if self.cfg.get("mqtt") else None
            while not stop.is_set():
                try:
                    await asyncio.wait_for(changed.wait(), 1.0)
                except asyncio.TimeoutError:
                    continue
                changed.clear()
                for topic, body in readings.messages("line1"):
                    station = topic.split("/")[2]
                    body, self.heard = self.on_time(station, body), time.time()
                    self.now = datetime.fromisoformat(body["ts"]).timestamp()
                    self.brain.say(dict(k="tel", station=station, m=body))
                for x in [x for x in self.coming if x[0] <= self.now]:
                    self.coming.remove(x)
                    asyncio.ensure_future(self.act(dict(do="arrived", part=x[1]), "store"))
            if listener:
                listener.loop_stop()
        finally:
            stop.set()
            if client:
                await client.disconnect()
            self.brain.stop()
            await asyncio.gather(*tasks, return_exceptions=True)

    async def _speed(self, station: str, v: float) -> None:
        """Asks the real controller for a speed, through the one node that the plant has named for it, in the type of that node."""
        from asyncua import Client, ua
        from roottwin.enterprise.security import secure
        src = self.cfg["opcua"]
        client = Client(url=src["endpoint"], timeout=4)
        await secure(client, src)
        async with client:
            node = client.get_node(self.cfg["speed_node"].format(station=station))
            kind = await node.read_data_type_as_variant_type()
            if kind not in (ua.VariantType.Float, ua.VariantType.Double):
                raise TypeError(f"the node is a {kind.name}, it cannot hold {v}")
            await node.write_value(ua.Variant(v, kind))

    def _listen(self, changed: asyncio.Event, _readings):
        """Another connector publishes the plant on the broker already: factory/<pack id>/<STATION>/telemetry."""
        import paho.mqtt.client as mqtt
        loop, c = asyncio.get_running_loop(), mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"roottwin-live-{self.id}")
        c.on_connect = lambda cl, *_: cl.subscribe(f"factory/{self.id}/+/telemetry")

        def on_message(_c, _u, msg):
            try:
                body = json.loads(msg.payload)
            except ValueError:
                return
            if isinstance(body, dict):
                station, self.heard = msg.topic.split("/")[2], time.time()
                loop.call_soon_threadsafe(lambda: self.brain.say(dict(k="tel", station=station, m=self.on_time(station, body))))
        c.on_message = on_message
        c.connect_async(os.getenv("MQTT_HOST", "localhost"), int(os.getenv("MQTT_PORT", "1883")))
        c.loop_start()
        return c


live: Live | None = None


def plant() -> Live:
    if live is None or live.brain is None:
        raise HTTPException(503, "No live plant is connected. Start with: python -m roottwin.live")
    return live


@router.get("")
def about(request: Request) -> dict:
    """Also without a plant: the page asks this first."""
    if live is None or live.brain is None:
        return dict(on=False)
    p = auth.person(request)
    return dict(on=True, plant=live.id, pack=live.pack if p else None, simulated=live.demo is not None, source=(live.cfg.get("opcua") or {}).get("endpoint", "simulated PLC" if live.demo else "MQTT"), **live.health(), me=auth.me_of(p), login=bool(auth.people.all()))


@router.get("/stream")
async def stream(request: Request) -> StreamingResponse:
    auth.need(request, "see")
    x = plant()

    async def feed():
        name, q, asked = f"e{next(x.count)}", asyncio.Queue(maxsize=48), time.monotonic()
        x.eyes[name] = q
        try:
            yield f"data: {json.dumps(dict(k='hello', plant=x.id))}\n\ndata: {x.orders()}\n\n"
            x.brain.say(dict(k="sync", id=name))
            while live is x:                                 # the server closes: the page tries again by itself
                try:
                    yield f"data: {(await asyncio.wait_for(q.get(), 1)).strip()}\n\n"
                except asyncio.TimeoutError:
                    if await request.is_disconnected():
                        return
                if time.monotonic() - asked > AGAIN:         # still somebody who may look? A session ends, a person is removed
                    asked, p = time.monotonic(), auth.person(request)
                    if p is None or not p.may("see"):
                        return
        finally:
            x.eyes.pop(name, None)
    return StreamingResponse(feed(), media_type="text/event-stream", headers={"cache-control": "no-store", "x-accel-buffering": "no"})


async def body_of(request: Request, most: int = 4000) -> dict:
    """What was sent, as far as it is JSON of a usual size. Not read any further than that."""
    raw = b""
    async for piece in request.stream():
        raw += piece
        if len(raw) > most:
            raise HTTPException(413, f"This is too much at once: {most // 1000} kilobytes are the limit.")
    try:
        m = json.loads(raw)
        json.dumps(m, ensure_ascii=False).encode()           # half a character can be sent as JSON, but nobody can write it down
    except ValueError:
        m = None
    if not isinstance(m, dict):
        raise HTTPException(422, "not understood")
    return m


@router.post("/act")
async def act(request: Request) -> dict:
    x, first = plant(), auth.need(request, "see")
    m = await body_of(request, 400_000 if first.may("import") else 4000)                 # the lists of a company are long
    a = m.get("a")
    if not isinstance(a, dict) or not isinstance(a.get("do"), str):
        raise HTTPException(422, "not understood")
    p = auth.need(request, a["do"])
    who = str(m.get("who") or "")[:40] if p.role == "everything" else p.name             # nobody signs for a colleague
    if p.role == "technician" and "who" in a:
        a["who"] = p.name
    why = await x.act(a, who or p.name)
    long = {k: f"{len(v)} rows" for k, v in a.items() if isinstance(v, list) and len(v) > 20}
    x.note({**a, **long, "ok": why is None, **({"why": why} if why else {})}, who or p.name, p.role)
    if why:
        raise HTTPException(409, why)
    return {}


@router.post("/hand")
async def hand(request: Request) -> dict:
    x = plant()
    if x.demo is None:
        raise HTTPException(404, "This is a real plant: only people have hands here.")
    if auth.need(request, "see").role == "viewer":
        raise HTTPException(403, "Only from this computer.")
    m = await body_of(request)
    if m.get("do") not in HANDS or not isinstance(m.get("args"), list) or len(m["args"]) > 3 or not all(isinstance(a, (str, int, float)) for a in m["args"]):
        raise HTTPException(422, "not understood")
    return dict(result=await x.demo(m["do"], *m["args"]))


@router.get("/orders")
def orders(request: Request) -> dict:
    auth.need(request, "see")
    return json.loads(plant().orders())


@router.post("/orders")
async def again(request: Request) -> dict:
    """A person has looked, or corrected the mapping: try once more."""
    x, p = plant(), auth.need(request, "outbox")
    m = await body_of(request)
    if x.outbox is None or not isinstance(m.get("key"), str):
        raise HTTPException(404, "There is no such order.")
    x.outbox.again(m["key"])
    x.note(dict(do="outbox", again=m["key"]), p.name, p.role)
    return {}


standin = APIRouter(prefix="/standin")                       # for --simulate: something that answers like a maintenance system (MaintainX), so that an order can be seen to arrive
_there: dict[str, dict] = {}


@standin.get("/v1/workorders/external/{ref}")
def standin_find(ref: str) -> dict:
    if ref not in _there:
        raise HTTPException(404, "not found")
    return dict(workOrder=_there[ref])


@standin.post("/v1/workorders", status_code=201)
async def standin_create(request: Request) -> dict:
    m = await body_of(request)
    ref = str(m.get("externalId"))
    if len(_there) > 500:
        _there.clear()
    _there.setdefault(ref, dict(id=4711 + len(_there), title=str(m.get("title"))[:200]))
    return _there[ref]


@router.get("/journal")
def journal(request: Request, after: int = 0, limit: int = 200) -> dict:
    auth.need(request, "audit")
    x = plant()
    return dict(entries=x.journal.since(max(after, len(x.journal) - max(1, min(limit, 1000)))), broken=x.journal.broken(), last=x.journal.last[:16])


def settings(path: Path = ROOT / "config" / "enterprise.yaml") -> dict:
    return (yaml.safe_load(path.read_text(encoding="utf-8")) or {}).get("live") or {}


@asynccontextmanager
async def running(simulate: bool, pack: str | None = None, factor: float = 300.0, autopilot: bool = False, keep: bool = False, plc: int = 8050, here: str = ""):
    """The live plant, as long as the server around it runs. Used by main() below and by roottwin/api.py (ROOTTWIN_LIVE).
    `here`: address of this server; a simulated plant sends its work orders to the stand-in there. `keep`: go on with what the agents of
    a simulated plant knew last time. Usually they start anew, because the simulated controller does too: its worn parts are other ones."""
    global live
    cfg = {"pack": pack or "config/plants/roottwin-line.json"} if simulate else settings()
    if not cfg.get("pack"):
        raise RuntimeError("No plant: fill in the block `live` of config/enterprise.yaml, or start with --simulate.")
    folder = DATA / "simulated" if simulate else DATA
    if not simulate:
        os.environ.pop("ROOTTWIN_OPEN", None)                # a real plant is never open to everybody
    if autopilot and not simulate:
        raise RuntimeError("--autopilot says yes to every plan. It is for a simulated plant only.")
    if simulate and not keep:
        for f in [*folder.glob("*.state.json"), *folder.glob("*.outbox.db")]:
            f.unlink()
    box = dict(outbox="maintainx", mapping=dict(system="stand-in for a maintenance system", base=f"{here}/standin", auth="none")) if here else {}
    live, stop = Live(cfg, folder), asyncio.Event()
    task = asyncio.create_task(live.run(stop, dict(endpoint=f"opc.tcp://127.0.0.1:{plc}/plc/", factor=factor, **box) if simulate else None, ("--autopilot",) if autopilot else ()))
    task.add_done_callback(lambda t: t.cancelled() or not t.exception() or log.error("the live plant stopped: %s", t.exception()))
    try:
        yield live
    finally:
        stop.set()
        await asyncio.gather(task, return_exceptions=True)
        live = None


def main() -> None:
    import uvicorn
    from fastapi import FastAPI
    from fastapi.staticfiles import StaticFiles

    from roottwin.rooms import router as rooms_router
    from roottwin.voice import router as voice_router
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--simulate", action="store_true", help="a simulated PLC on this computer instead of the plant in config/enterprise.yaml")
    p.add_argument("--pack", help="plant file for --simulate (default: config/plants/roottwin-line.json)")
    p.add_argument("--factor", type=float, default=300.0, help="--simulate: minutes of the plant per minute of ours")
    p.add_argument("--autopilot", action="store_true", help="--simulate: somebody who says yes when the Guard is content, for a stand")
    p.add_argument("--keep", action="store_true", help="--simulate: go on with what the agents knew last time (usually they start anew, like the simulated controller)")
    p.add_argument("--fresh", action="store_true", help=argparse.SUPPRESS)               # what --simulate does anyway now
    p.add_argument("--network", action="store_true", help="let other devices in the network look (without people entered, only this computer gives orders)")
    p.add_argument("--certificate", help="for --network: file with the certificate of this server (PEM), so that passwords do not travel readable")
    p.add_argument("--key", help="file with the key of the certificate (PEM)")
    p.add_argument("--port", type=int, default=8040)
    p.add_argument("--open", action="store_true")
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logging.getLogger("asyncua").setLevel(logging.ERROR)
    if not a.simulate and not settings().get("pack"):
        raise SystemExit("No plant: fill in the block `live` of config/enterprise.yaml, or start with --simulate.")
    if a.autopilot and not a.simulate:
        raise SystemExit("--autopilot says yes to every plan. It is for a simulated plant only.")
    if not BRAIN.is_file():
        raise SystemExit("The night watch is not built yet: cd frontend, then npm run build")
    if a.network and not a.certificate and auth.people.all():
        print("Careful: without --certificate and --key the passwords of other devices travel readable through the network.")

    @asynccontextmanager
    async def lifespan(_app):
        async with running(a.simulate, a.pack, a.factor, a.autopilot, a.keep, a.port + 10, f"http://127.0.0.1:{a.port}" if not a.certificate else ""):
            yield
    app = FastAPI(lifespan=lifespan)
    app.include_router(router)
    if a.simulate:
        app.include_router(standin)
    app.include_router(auth.router)
    app.include_router(rooms_router)
    app.include_router(voice_router, dependencies=[Depends(auth.looks)])          # its answers cost money
    app.mount("/", StaticFiles(directory=ROOT / "frontend" / "dist", html=True))
    host = os.environ["ROOTTWIN_HOST"] = "0.0.0.0" if a.network else "127.0.0.1"
    url = f"http{'s' if a.certificate else ''}://127.0.0.1:{a.port}/?ops=live"
    print(f"Live control room   {url}" + (f"   (simulated plant, {a.factor:g} times faster)" if a.simulate else ""))
    if a.open:
        import webbrowser
        threading.Timer(3, webbrowser.open, (url,)).start()
    uvicorn.run(app, host=host, port=a.port, log_level="warning", timeout_graceful_shutdown=3, ssl_certfile=a.certificate, ssl_keyfile=a.key)       # open pages do not hold up the end


if __name__ == "__main__":
    main()
