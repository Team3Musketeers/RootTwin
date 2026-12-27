"""A PLC that does not exist, speaking real OPC UA: every tag of a plant pack, wear that nobody outside can see, and a clock
that may run faster than ours. For demonstrations and tests of the live control room (roottwin/live.py).

    python -m roottwin.enterprise.plc_sim --pack config/plants/roottwin-line.json --factor 300 --trouble PRS.bearing:spall:30:420

Address space (namespace urn:roottwin:plc-sim, string ids):
    <every tag of the pack>          raw value of the controller, before scale and offset; also the tags of `tells` and `ambient`
    PlantClock                       DateTime: the time inside the plant. With --factor 1 it is the time of this computer
    <ST>.SpeedSetpoint               writable. The PLC keeps it between 0.5 and 1: whoever writes 3 gets 1
    Demo                             an object with methods. A real PLC has none of this: here it stands for hands, eyes and bad luck
        Lock(part)   Swap(part) -> [was it worn, how far gone, what else a person saw]   Probe(part, tool) -> found?
        Look(station) -> [part, what a person says]   NewSensor(tag) -> was it bad?
        Trouble(part, kind, hours)   Creep(tag, per hour)   Jump(station, share)   Pace(factor)

On purpose this is not the simulator of the agents (frontend/src/ops/world.ts) in another language. The table below was written
from maintenance practice without looking at their library, wear pauses and jumps, every machine answers up to 30 % stronger or
weaker, noise remembers, iron warms up slowly, the hall is warmer in the afternoon. The agents have to cope.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from asyncua import Server, ua, uamethod

log = logging.getLogger("roottwin.plc_sim")
D0, DAY = 0.03, 1440
NS = "urn:roottwin:plc-sim"
# kind -> (part it happens to, tool that proves it, how much less wear at less speed, change of each measure at the stop, what a person says who looks)
KINDS: dict[str, tuple[str, str, float, dict[str, float], str]] = {
    "spall": ("bearing", "pen", 2, dict(vibration=3.0, temperature=0.3, current=0.06), "a rough, grinding bearing"),
    "dry": ("bearing", "camera", 2, dict(temperature=0.9, vibration=0.6, current=0.2), "a bearing that is blue from heat"),
    "winding": ("motor", "meter", 3, dict(temperature=0.8, current=0.4, vibration=0.1), "a smell of burnt varnish at the motor"),
    "rotor": ("motor", "meter", 3, dict(vibration=1.2, current=0.4, temperature=0.15), "a motor that hums in beats"),
    "spider": ("coupling", "look", 2, dict(vibration=1.4, cycle=0.04, temperature=0.05), "rubber crumbs under the coupling"),
    "alignment": ("coupling", "pen", 2, dict(vibration=2.2, temperature=0.3, current=0.08), "a coupling that wobbles"),
    "pitting": ("gearbox", "oil", 3, dict(vibration=1.5, particles=5.0, temperature=0.2), "glitter in the gear oil"),
    "oil": ("gearbox", "camera", 2, dict(temperature=1.0, vibration=0.5, particles=1.0), "an oil puddle under the gearbox"),
    "belt": ("belt", "look", 2, dict(cycle=0.18, temperature=0.35, current=0.1, vibration=0.4), "black dust at the belt"),
    "crack": ("shaft", "pen", 4, dict(vibration=1.9, temperature=0.05), "a shaft that wobbles"),
    "cavitation": ("pump", "pen", 4, dict(flow=-0.45, vibration=1.3, pressure=-0.3, current=-0.08, cycle=0.1), "a pump that sounds like gravel"),
    "leak": ("seal", "look", 1.5, dict(pressure=-0.35, temperature=0.15, flow=-0.15), "water under the shaft"),
    "piston": ("cylinder", "watch", 1.5, dict(cycle=0.35, pressure=-0.25, temperature=0.08), "a cylinder that moves slowly"),
    "spool": ("valve", "watch", 1, dict(cycle=0.24, current=0.1, pressure=-0.12), "a valve that hesitates"),
    "clogged": ("filter", "look", 1, dict(pressure=1.8, flow=-0.3, temperature=0.1, cycle=0.05), "a filter gauge in the red"),
    "nut": ("screw", "meter", 2, dict(current=0.5, vibration=0.7, cycle=0.07), "play in the screw"),
    # what no library knows
    "brake": ("motor", "look", 2, dict(current=0.55, cycle=0.14, temperature=0.5), "Dragging brake"),
    "creep": ("bearing", "look", 2, dict(temperature=0.65, vibration=0.15, cycle=0.06, current=0.2), "Bearing creeps on its shaft"),
    "thick": ("gearbox", "look", 2, dict(current=0.3, cycle=0.2, particles=0.9, temperature=0.1), "Wrong oil"),
    "hose": ("cylinder", "look", 1, dict(pressure=-0.5, cycle=0.1, current=0.05), "Leaking air hose"),
}
STRANGE = {"brake", "creep", "thick", "hose"}
# noise of one value a minute, how much of a fault a neighbour's sensor feels, usual value
MEASURES: dict[str, tuple[float, float, float]] = dict(vibration=(0.045, 0.35, 1.8), temperature=(0.01, 0.2, 55), current=(0.02, 0.85, 12), cycle=(0.01, 1.0, 57), pressure=(0.02, 0.45, 6), flow=(0.02, 0.5, 40), particles=(0.07, 0.0, 40))


def clock(s: str) -> int:
    return int(s[:2]) * 60 + int(s[3:])


class Plant:
    """The hidden truth. One step is one minute of the plant."""

    def __init__(self, pack: dict, seed: int = 1, hall: float = 2.0, plain: bool = False):
        """`hall`: °C the hall swings around its mean. `plain`: no pauses, no differences between machines (for tests)."""
        self.pack, self.rng, self.t, self.hall, self.plain = pack, random.Random(seed), 0.0, hall, plain
        self.st = {s["id"]: s for s in pack["stations"]}
        self.parts = {f"{s['id']}.{d['id']}": d["type"] for s in pack["stations"] for d in s["drive"]}
        self.order = list(self.st)
        self.speed = dict.fromkeys(self.st, 1.0)
        self.locked: dict[str, str] = {}                    # station -> part under lock
        self.down: dict[str, str] = {}
        self.wear: dict[str, dict] = {}                      # part -> {kind, d, k, pause}
        self.jump: dict[str, float] = {}                     # station -> share by which its load has changed for good
        self.count = dict.fromkeys(self.st, 0.0)
        self.buf = {s["id"]: s["buffer"] * 0.5 for s in pack["stations"]}
        self.hungry = dict.fromkeys(self.st, 0.0)
        self._noise: dict[str, float] = {}
        self._iron: dict[str, tuple[float, float]] = {}      # temperature, when it was looked at last
        self._own: dict[tuple[str, str], float] = {}
        self.creeps: dict[str, tuple[float, float, float]] = {}      # tag -> error now, per hour, since
        self.start = clock(pack["calendar"]["startsAt"])

    # ------------------------------------------------------------ what happens
    def stopped(self) -> bool:
        m = (self.t + self.start) % DAY
        return any((m - clock(s["at"])) % DAY < s["minutes"] for s in self.pack["calendar"]["stops"])

    def able(self, s: str) -> bool:
        return self.st[s].get("units", 1) - (s in self.locked) - (s in self.down) >= self.st[s].get("need", 1)

    def turns(self, s: str) -> bool:
        return not self.stopped() and self.able(s) and self.hungry[s] <= 3

    def trouble(self, part: str, kind: str, hours: float) -> bool:
        if kind not in KINDS or self.parts.get(part) != KINDS[kind][0] or part in self.wear or not 0.5 <= hours <= 2000:
            return False
        self.wear[part] = {"kind": kind, "d": D0, "k": math.log(1 / D0) / (hours * 60), "pause": 0.0}
        return True

    def step(self) -> None:
        self.t += 1
        stop = self.stopped()
        for part, w in self.wear.items():
            s = part.split(".")[0]
            if stop or s in self.down or s in self.locked:
                continue
            if not self.plain:
                if w["pause"] > 0:
                    w["pause"] -= 1
                    continue
                if self.rng.random() < 1 / 400:              # sometimes a crack rests, sometimes it jumps
                    if self.rng.random() < 0.7:
                        w["pause"] = self.rng.uniform(20, 120)
                    else:
                        w["d"] *= 1.15
            w["d"] *= math.exp(w["k"] * self.speed[s] ** KINDS[w["kind"]][2] + 0.02 * self.rng.gauss(0, 1) * math.sqrt(3 * w["k"]))
            if w["d"] >= 1:
                w["d"] = 1.0
                self.down[s] = part
                log.info("plant %s: %s failed", self.label(), part)
        if stop:
            return
        for i in reversed(range(len(self.order))):           # units flow through the buffers, last station first
            s = self.order[i]
            cap = 60 / self.st[s]["cycleSec"] * self.speed[s] if self.able(s) else 0.0
            have = self.buf[self.order[i - 1]] if i else math.inf
            room = math.inf if i == len(self.order) - 1 else self.st[s]["buffer"] - self.buf[s]
            q = max(0.0, min(cap, have, room))
            self.hungry[s] = self.hungry[s] + 1 if cap and q < cap * 0.2 else 0
            if i:
                self.buf[self.order[i - 1]] -= q
            if i < len(self.order) - 1:
                self.buf[s] += q
            self.count[s] += q

    def label(self) -> str:
        m = int(self.t + self.start)
        return f"day {m // DAY + 1} {m % DAY // 60:02}:{m % 60:02}"

    # ------------------------------------------------------------ what sensors show
    def air(self) -> float:
        return 22 + self.hall * math.sin(2 * math.pi * (self.t + self.start - 540) / DAY)

    def reading(self, sig: dict) -> float | None:
        """Engineering value of one signal now; None: this controller gives nothing while the machine stands."""
        s, tag, what = sig["on"].split(".")[0], sig["tag"], sig["measures"]
        noise, near, usual = MEASURES[what]
        on, v = self.turns(s), self.speed[s]
        normal = sig.get("normal") or (self.st[s]["cycleSec"] if what == "cycle" else usual)
        k = 1.0 + self.jump.get(s, 0.0) * dict(current=1.0, temperature=0.4, vibration=0.6).get(what, 0.0)
        for part, w in self.wear.items():
            if part.split(".")[0] == s:
                own = self._own.setdefault((tag, part), 1.0 if self.plain else self.rng.uniform(0.7, 1.3))
                k += KINDS[w["kind"]][3].get(what, 0.0) * (1.0 if part == sig["on"] else near) * w["d"] * own
        x = normal * dict(vibration=v, flow=v, current=0.35 + 0.65 * v, cycle=1 / v).get(what, 1.0) * max(0.05, k)
        if what == "temperature":
            target = self.air() + (normal * max(0.05, k) - 22) * (0.5 + 0.5 * v) if on else self.air()
            was, at = self._iron.get(tag, (target, self.t))
            x = was + (target - was) * (1 - math.exp(-(self.t - at) / 25))
            self._iron[tag] = (x, self.t)
        elif not on:
            if what in ("cycle", "particles"):
                return None
            x = 0.03 * normal
        e = self._noise[tag] = 0.4 * self._noise.get(tag, 0.0) + math.sqrt(1 - 0.16) * self.rng.gauss(0, 1)
        wrong, per_hour, since = self.creeps.get(tag, (0.0, 0.0, 0.0))
        return x * (1 + noise * e) * (1 + wrong + per_hour * (self.t - since) / 60)

    # ------------------------------------------------------------ hands and eyes
    def swap(self, part: str) -> tuple[bool, float, str]:
        s, w = part.split(".")[0], self.wear.pop(part, None)
        self.locked.pop(s, None)
        if self.down.get(s) == part:
            del self.down[s]
        return w is not None, w["d"] if w else 0.0, KINDS[w["kind"]][4] if w and w["kind"] in STRANGE else ""

    def probe(self, part: str, tool: str) -> bool:
        w = self.wear.get(part)
        right = bool(w) and KINDS[w["kind"]][1] == tool
        return self.rng.random() < ((0.95 if w["d"] > 0.06 else 0.5) if right else 0.3 if w and w["d"] > 0.1 else 0.04)

    def look(self, station: str) -> tuple[str, str, float]:
        """What a person sees who looks at the whole station: the part, what is wrong with it, how far gone."""
        here = sorted((w["d"], p) for p, w in self.wear.items() if p.split(".")[0] == station)
        if here and here[-1][0] > 0.05:
            d, p = here[-1]
            return p, KINDS[self.wear[p]["kind"]][4], d
        return "", "the material is harder since a while, the machine is fine" if station in self.jump else "", 0.0


def morning(pack: dict) -> datetime:
    """Start of the first shift today, in the time zone of the plant."""
    try:
        zone = ZoneInfo(pack["calendar"].get("zone", "UTC"))
    except ZoneInfoNotFoundError:                            # Windows without the package tzdata
        zone = datetime.now().astimezone().tzinfo
    m = clock(pack["calendar"]["startsAt"])
    return datetime.now(zone).replace(hour=m // 60, minute=m % 60, second=0, microsecond=0).astimezone(timezone.utc)


async def serve(pack: dict, endpoint: str, factor: float = 300.0, seed: int = 11, hall: float = 2.0, plain: bool = False, beat: float = 0.2, begin: datetime | None = None,
                plan=(), stop: asyncio.Event | None = None, ready: asyncio.Event | None = None, ahead: float = 0.0) -> Plant:
    """plan: (part, kind, hours, minute) - trouble that starts by itself. ahead: minutes of the plant that pass before anybody can connect."""
    plant, stop, pace = Plant(pack, seed, hall, plain), stop or asyncio.Event(), [factor]
    server = Server()
    await server.init()
    server.set_endpoint(endpoint)
    server.set_server_name("RootTwin simulated PLC")
    server.set_security_policy([ua.SecurityPolicyType.NoSecurity])
    idx = await server.register_namespace(NS)
    root = await server.nodes.objects.add_folder(idx, pack["id"])
    begin = begin or morning(pack)
    text, number, flag, whole = ua.VariantType.String, ua.VariantType.Double, ua.VariantType.Boolean, ua.VariantType.Int64

    async def var(name: str, value, kind=number):
        return await root.add_variable(ua.NodeId(name, idx), name, value, kind)
    nodes = {s["tag"]: await var(s["tag"], float(s.get("normal") or 0.0)) for s in pack["signals"]}
    when = await var("PlantClock", begin, ua.VariantType.DateTime)
    tells = [(await var(tag, {"running": True, "speed": 1.0, "count": 0, "product": "A"}[k], kind), s["id"], k, kind) for s in pack["stations"] for k, tag in s.get("tells", {}).items()
             for kind in [{"running": flag, "speed": number, "count": whole, "product": text}[k]]]
    air = await var(pack["ambient"]["tag"], 22.0) if "ambient" in pack else None
    wish = {s: await var(f"{s}.SpeedSetpoint", 1.0) for s in plant.st}
    for n in wish.values():
        await n.set_writable()
    demo = await root.add_object(ua.NodeId("Demo", idx), "Demo")

    def give(name: str, args: list, out: list):
        def add(f):
            async def call(_parent, *a):
                return f(*a)                                 # several answers have to stay a tuple: a list would travel as one array
            todo.append(demo.add_method(ua.NodeId(f"Demo.{name}", idx), name, uamethod(call), args, out))
        return add
    todo: list = []
    give("Swap", [text], [flag, number, text])(plant.swap)
    give("Probe", [text, text], [flag])(plant.probe)
    give("Look", [text], [text, text, number])(plant.look)
    give("Trouble", [text, text, number], [flag])(plant.trouble)

    @give("Lock", [text], [flag])
    def lock(part):
        if part not in plant.parts:
            return False
        plant.locked[part.split(".")[0]] = part
        return True

    @give("NewSensor", [text], [flag])
    def sensor(tag):
        return plant.creeps.pop(tag, None) is not None

    @give("Creep", [text, number], [flag])
    def creep(tag, per_hour):
        plant.creeps[tag] = (0.0, max(-0.2, min(0.2, per_hour)), plant.t)
        return tag in nodes

    @give("Jump", [text, number], [flag])
    def jump(station, share):
        plant.jump[station] = max(-0.3, min(0.3, share))
        return station in plant.st

    @give("Pace", [number], [flag])
    def faster(f):
        pace[0] = max(1.0, min(3000.0, f))
        return True
    for t in todo:
        await t

    later, rest = sorted(plan, key=lambda x: x[3]), ahead
    async with server:
        first = True
        while not stop.is_set():
            began = asyncio.get_running_loop().time()
            rest += beat * pace[0] / 60
            while rest >= 1:
                rest -= 1
                while later and later[0][3] <= plant.t:
                    plant.trouble(*later.pop(0)[:3])
                for s, n in wish.items():
                    plant.speed[s] = max(0.5, min(1.0, float(await n.read_value())))
                plant.step()
            now = begin + timedelta(minutes=plant.t + rest)

            async def show(node, value, kind):
                await node.write_value(ua.DataValue(ua.Variant(value, kind), SourceTimestamp=now))
            for sig in pack["signals"]:
                x = plant.reading(sig)
                if x is not None:                            # else the last value stays, as in a real controller
                    await show(nodes[sig["tag"]], (x - sig.get("offset", 0.0)) / sig.get("scale", 1.0), number)
            for node, s, k, kind in tells:
                await show(node, {"running": plant.turns(s), "speed": plant.speed[s] if plant.turns(s) else 0.0, "count": int(plant.count[s]), "product": "A"}[k], kind)
            if air:
                a = pack["ambient"]
                await show(air, (plant.air() - a.get("offset", 0.0)) / a.get("scale", 1.0), number)
            await show(when, now, ua.VariantType.DateTime)   # last: whoever reads the clock gets values that are at least as new
            if first and ready:
                ready.set()
            first = False
            try:
                await asyncio.wait_for(stop.wait(), max(0.01, beat - (asyncio.get_running_loop().time() - began)))
            except asyncio.TimeoutError:
                pass
    return plant


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--pack", default="config/plants/roottwin-line.json")
    p.add_argument("--endpoint", default="opc.tcp://127.0.0.1:4850/plc/")
    p.add_argument("--factor", type=float, default=300.0, help="minutes of the plant per minute of ours")
    p.add_argument("--trouble", action="append", default=[], help="part:kind:hours:minute, for example PRS.bearing:spall:30:420. Kinds: " + ", ".join(KINDS))
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("asyncua").setLevel(logging.WARNING)
    plan = [(x[0], x[1], float(x[2]), float(x[3])) for x in (t.split(":") for t in a.trouble)]
    log.info("simulated PLC at %s, %g minutes of the plant per minute", a.endpoint, a.factor)
    asyncio.run(serve(json.loads(Path(a.pack).read_text(encoding="utf-8")), a.endpoint, a.factor, plan=plan))


if __name__ == "__main__":
    main()
