"""Enterprise connector: real plant data into the twin (OPC UA PLC nodes and MQTT topics -> machine telemetry).

    python -m roottwin.enterprise.connector                 # uses config/enterprise.yaml `sources`

Each mapping turns one external value into one sensor of a line machine. Every `period_s` the connector publishes what is
new per machine on factory/<line>/<machine>/telemetry with source=plc|mqtt - the same message the simulator sends - so the
AI detector, the diagnosis graph / Bayesian network and the 3D twin work on real data unchanged.

A source can also name a plant pack (config/plants/*.json) instead of a list of mappings: then every tag of the pack is
read, converted to its engineering unit, and published as factory/<pack id>/<STATION>/telemetry:

    {"ts": "2026-12-26T21:30:05+00:00",                    the clock of the plant, not of this computer
     "sensors": {"bearing.vibration": 2.31, "cycle": 57.2}, names of the pack
     "run": {"on": true, "speed": 1.0, "count": 1204},      what the controller says about the machine (block `tells`)
     "bad": ["motor.current"], "source": "plc"}             the controller itself does not trust these values

The agents of the control room listen to exactly this (roottwin/live.py). See docs/ADAPTABILITY_ARCHITECTURE.md.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
from datetime import datetime, timezone
from pathlib import Path

import yaml

log = logging.getLogger("roottwin.connector")
CONFIG = Path(__file__).resolve().parents[2] / "config" / "enterprise.yaml"
SENSORS = {"vibration", "temperature", "current", "cadence"}


def rows(pack: dict) -> list[dict]:
    """One mapping per tag of a plant pack: the signals, what the controllers tell, the hall thermometer."""
    from roottwin.plant import HALL, signals, told
    out = [{"machine": x.station, "sensor": x.sensor, "scale": x.scale, "offset": x.offset, "line": pack["id"], "tag": x.tag} for x in signals(pack)]
    out += [{"machine": station, "sensor": f"run.{name}", "run": name, "line": pack["id"], "tag": tag} for station, name, tag in told(pack)]
    if a := pack.get("ambient"):
        out.append({"machine": HALL, "sensor": "hall", "scale": a.get("scale", 1.0), "offset": a.get("offset", 0.0), "line": pack["id"], "tag": a["tag"]})
    return out


def expand(cfg: dict) -> dict:
    """Replaces `pack: <file>` in a source by one mapping per tag of that plant pack."""
    from roottwin.plant import load
    src = cfg.get("sources") or {}
    of = lambda s: rows(load(CONFIG.parents[1] / s["pack"]))                     # noqa: E731
    opcua = [s if "pack" not in s else {**s, "map": [{**r, "node": f"{s.get('prefix', 'ns=2;s=')}{r['tag']}"} for r in of(s)]} for s in src.get("opcua") or []]
    mqtt = [m for s in src.get("mqtt") or [] for m in ([s] if "pack" not in s else [{**r, "topic": f"{s.get('prefix', '')}{r['tag']}"} for r in of(s)])]
    return {**cfg, "sources": {**src, "opcua": opcua, "mqtt": mqtt}}


def external_machines(cfg: dict | None = None, path: Path = CONFIG) -> set[str]:
    """Machines fed by a real source in the config (the simulator must not publish sensors for them)."""
    if cfg is None:
        if not path.exists():
            return set()
        cfg = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    src = cfg.get("sources") or {}
    out = {m["machine"] for s in src.get("opcua") or [] for m in s.get("map") or []}       # a pack is another plant: not our simulated line
    return out | {s["machine"] for s in src.get("mqtt") or [] if "machine" in s}


def moment(ts) -> datetime:
    """A time stamp as a source gives it (ISO text, seconds or milliseconds since 1970, a date) with its zone. Now, if there is none."""
    if isinstance(ts, (int, float)) and not isinstance(ts, bool):
        return datetime.fromtimestamp(ts / 1000 if ts > 1e11 else ts, timezone.utc)
    if isinstance(ts, str):
        try:
            ts = datetime.fromisoformat(ts)
        except ValueError:
            ts = None
    if not isinstance(ts, datetime):
        return datetime.now(timezone.utc)
    return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)


class Readings:
    """What came in, sorted by machine. A value goes out once: silence of the plant stays silence."""

    def __init__(self):
        self.values: dict[str, dict[str, float]] = {}          # the latest of everything: machine -> sensor -> value
        self._new: dict[str, dict] = {}

    def put(self, m: dict, raw, source: str, ts=None, good: bool = True) -> bool:
        """Takes one raw value through its mapping (scale, offset). False if it is not a number, or the source does not trust it."""
        if m["sensor"] not in SENSORS and "line" not in m:
            raise ValueError(f"unknown sensor {m['sensor']} (use {sorted(SENSORS)})")
        if isinstance(raw, dict):
            raw, ts = raw.get("value"), raw.get("ts", ts)
        key, ts = f"{m['line']}/{m['machine']}" if "line" in m else m["machine"], moment(ts)
        box = self._new.setdefault(key, {"sensors": {}, "run": {}, "bad": [], "source": source, "ts": ts})
        box["ts"] = max(box["ts"], ts)
        if "run" in m:                                          # running, speed, count: numbers. A product may have a name
            if raw is None or not good:
                return False
            try:
                v = bool(raw) if m["run"] == "on" else str(raw) if m["run"] == "product" else float(raw)
            except (TypeError, ValueError):
                return False
            if isinstance(v, float) and not math.isfinite(v):               # "not a number" would spoil the whole message
                return False
            box["run"][m["run"]] = v
            return True
        try:
            v = float(raw)
            if not good or not math.isfinite(v):
                raise ValueError
        except (TypeError, ValueError):
            if m["sensor"] not in box["bad"]:
                box["bad"].append(m["sensor"])
            return False
        box["sensors"][m["sensor"]] = self.values.setdefault(key, {})[m["sensor"]] = v * m.get("scale", 1.0) + m.get("offset", 0.0)
        return True

    def messages(self, line: str) -> list[tuple[str, dict]]:
        """What is new since the last call, one message per machine."""
        new, self._new = self._new, {}
        return [(f"factory/{mid if '/' in mid else f'{line}/{mid}'}/telemetry", {"ts": b["ts"].isoformat(), "source": b["source"], "sensors": b["sensors"], **{k: b[k] for k in ("run", "bad") if b[k]}})
                for mid, b in new.items() if b["sensors"] or b["run"]]


async def poll_opcua(src: dict, readings: Readings, stop: asyncio.Event, changed: asyncio.Event | None = None) -> None:
    """Reads all mapped nodes of one OPC UA server (PLC, PLCSIM, Codesys, Factory I/O...) in one request, and keeps reconnecting.

    `clock`: a node with the time of the plant. Without it each value brings the time stamp of its source."""
    from asyncua import Client
    wait = 1.0
    while not stop.is_set():
        try:
            client = Client(url=src["endpoint"], timeout=4)
            if src.get("security", "none") != "none" or src.get("user"):
                from roottwin.enterprise.security import secure
                await secure(client, src)
            async with client:
                nodes = [client.get_node(m["node"]) for m in src["map"]]
                clock = [client.get_node(src["clock"])] if src.get("clock") else []
                log.info("connected to %s (%d nodes)", src["endpoint"], len(nodes))
                wait, told = 1.0, set()
                while not stop.is_set():
                    values = await client.read_attributes([*clock, *nodes])
                    now = values.pop(0).Value.Value if clock else None
                    for m, v in zip(src["map"], values):
                        good = v.StatusCode.is_good() and v.Value is not None
                        readings.put(m, v.Value.Value if v.Value is not None else None, "plc", now or v.SourceTimestamp, good)
                        if not good and m["node"] not in told:
                            told.add(m["node"])
                            log.warning("%s: %s", m["node"], v.StatusCode.name)
                    if changed:
                        changed.set()
                    await asyncio.sleep(src.get("period_s", 1.0))
        except (OSError, asyncio.TimeoutError, Exception) as e:      # noqa: BLE001 - a plant link must survive anything
            log.warning("OPC UA %s: %s - again in %.0f s", src["endpoint"], e or type(e).__name__, wait)
            try:
                await asyncio.wait_for(stop.wait(), wait)
            except asyncio.TimeoutError:
                wait = min(30.0, wait * 2)


def subscribe_mqtt(sources: list[dict], readings: Readings):
    """Subscribe to the mapped MQTT topics of the plant broker (default: the twin's own broker)."""
    import paho.mqtt.client as mqtt
    by_topic = {s["topic"]: s for s in sources}
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="roottwin-connector-sub")
    c.on_connect = lambda cl, *_: [cl.subscribe(t) for t in by_topic]

    def on_message(_c, _u, msg):
        try:
            raw = json.loads(msg.payload)
        except ValueError:
            raw = msg.payload.decode(errors="replace")
        readings.put(by_topic[msg.topic], raw, "mqtt")
    c.on_message = on_message
    c.connect(os.getenv("PLANT_MQTT_HOST", os.getenv("MQTT_HOST", "localhost")), int(os.getenv("PLANT_MQTT_PORT", os.getenv("MQTT_PORT", "1883"))))
    c.loop_start()
    return c


async def run(cfg: dict | None = None, publish=None, stop: asyncio.Event | None = None, period: float = 1.0) -> None:
    cfg = expand(cfg or yaml.safe_load(CONFIG.read_text(encoding="utf-8")))
    line, src = cfg.get("line", "line1"), cfg.get("sources") or {}
    stop = stop or asyncio.Event()
    readings = Readings()
    if publish is None:
        from roottwin.mqtt import MqttPublisher
        pub = MqttPublisher(client_id="roottwin-connector").start()
        publish = pub.publish_json
    tasks = [asyncio.create_task(poll_opcua(s, readings, stop)) for s in src.get("opcua") or []]
    mq = subscribe_mqtt(src["mqtt"], readings) if src.get("mqtt") else None
    if not tasks and not mq:
        log.warning("no sources configured in %s - nothing to forward", CONFIG)
    while not stop.is_set():
        for topic, body in readings.messages(line):
            publish(topic, body)
        try:
            await asyncio.wait_for(stop.wait(), timeout=period)
        except asyncio.TimeoutError:
            pass
    for t in tasks:
        t.cancel()
    if mq:
        mq.loop_stop()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("asyncua").setLevel(logging.WARNING)       # its INFO logs every publish cycle
    asyncio.run(run())
