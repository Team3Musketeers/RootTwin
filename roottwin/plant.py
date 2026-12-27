"""Plant packs on the server: the same JSON files the browser runs on (config/plants, schema in config/schema).

    python -m roottwin.plant check  config/plants/bottling-plant.json          # form and sense, one line per mistake
    python -m roottwin.plant tags   config/plants/bottling-plant.json          # what the connector will listen to
    python -m roottwin.plant replay config/plants/bottling-plant.json log.csv  # recorded raw values in normal units

A pack says once where a tag belongs and how its raw value becomes an engineering value (value * scale + offset). The
connector (roottwin/enterprise/connector.py) reads a whole pack with one line in config/enterprise.yaml.
The checks are those of frontend/src/ops/pack.ts; tests/test_plant.py keeps both in step.
"""
from __future__ import annotations

import csv
import json
import sys
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = ROOT / "config" / "schema" / "plant.schema.json"


@dataclass(frozen=True)
class Signal:
    tag: str
    station: str
    component: str | None
    measure: str
    unit: str | None
    normal: float | None
    scale: float
    offset: float

    @property
    def sensor(self) -> str:
        """Name inside a telemetry message: `bearing.vibration`, or `cycle` for a value of the whole station."""
        return f"{self.component}.{self.measure}" if self.component else self.measure

    def value(self, raw) -> float:
        return float(raw) * self.scale + self.offset


def load(path: str | Path) -> dict:
    pack = json.loads(Path(path).read_text(encoding="utf-8"))
    mistakes = check(pack)
    if mistakes:
        raise ValueError(f"{path}: " + "; ".join(mistakes))
    return pack


def check(pack) -> list[str]:
    """Form (schema) first, then sense: names that point nowhere, people without a shift, nobody who may lock out."""
    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    form = [f"{'.'.join(map(str, e.absolute_path)) or 'pack'}: {e.message}" for e in Draft202012Validator(schema).iter_errors(pack)]
    if form:
        return sorted(form)
    out: list[str] = []

    def twice(at: str, ids: list[str]) -> None:
        out.extend(f'{at}: "{i}" is used twice' for i in sorted({i for i in ids if ids.count(i) > 1}))

    if any(s["id"] == HALL for s in pack["stations"]):
        out.append(f'stations: "{HALL}" is the name of the hall thermometer')
    twice("stations", [s["id"] for s in pack["stations"]])
    twice("signals", [s["tag"] for s in pack["signals"]])
    twice("crew", [c["id"] for c in pack["crew"]])
    twice("orders", [o["id"] for o in pack["orders"]])
    twice("spares", [k for s in pack["spares"] for k in s.get("fits", [s["part"]])])
    kinds = {f"{s['id']}.{d['id']}": d["type"] for s in pack["stations"] for d in s["drive"]}
    out += [f'spares.{s["part"]}: there is no {s["part"]} called "{k}"' for s in pack["spares"] for k in s.get("fits", []) if kinds.get(k) != s["part"]]
    places = set()
    for s in pack["stations"]:
        twice(f"stations.{s['id']}.drive", [d["id"] for d in s["drive"]])
        places |= {s["id"]} | {f"{s['id']}.{d['id']}" for d in s["drive"]}
        if s.get("need", 1) > s.get("units", 1):
            out.append(f"stations.{s['id']}.need: needs {s['need']} machines but only {s.get('units', 1)} installed")
    out += [f'signals.{s["tag"]}: "{s["on"]}" is not in this plant' for s in pack["signals"] if s["on"] not in places]
    shifts = {s["name"] for s in pack["calendar"]["shifts"]}
    out += [f'crew.{c["id"]}: there is no shift called "{c["shift"]}"' for c in pack["crew"] if c["shift"] not in shifts]
    if not any(c["authorised"] for c in pack["crew"]):
        out.append("crew: nobody is authorised to lock a machine out: no repair would be possible")
    return out


def signals(pack: dict) -> list[Signal]:
    out = []
    for s in pack["signals"]:
        station, _, component = s["on"].partition(".")
        out.append(Signal(s["tag"], station, component or None, s["measures"], s.get("unit"), s.get("normal"), s.get("scale", 1.0), s.get("offset", 0.0)))
    return out


TELLS = {"running": "on", "speed": "speed", "count": "count", "product": "product"}      # block `tells` of a station -> name inside `run` of a message
HALL = "_hall"                                                                        # place of the hall thermometer in topics: no station may be called so


def told(pack: dict) -> list[tuple[str, str, str]]:
    """What the controllers say about the machines themselves: (station, name inside `run`, tag)."""
    return [(s["id"], TELLS[k], tag) for s in pack["stations"] for k, tag in s.get("tells", {}).items()]


def replay(pack: dict, path: str | Path) -> Iterator[tuple[str, dict[str, float]]]:
    """Rows of a recording (first column the time, then one column per tag) as (time, {STATION.sensor: value})."""
    known = {s.tag: s for s in signals(pack)}
    with open(path, encoding="utf-8-sig", newline="") as f:
        head = f.readline()
        f.seek(0)
        rows = csv.reader(f, delimiter=max(";,\t", key=head.count))
        columns = [known.get(c.strip()) for c in next(rows)]
        for row in rows:
            values = {}
            for s, cell in zip(columns[1:], row[1:]):
                try:
                    if s and cell.strip():
                        values[f"{s.station}.{s.sensor}"] = s.value(cell.strip().replace(",", ".") if ";" in head else cell)
                except ValueError:
                    continue                      # "Bad", "No data": historians write words for gaps
            yield row[0], values


def main(argv: list[str]) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")                  # units like °C on a Windows console
    if len(argv) < 2 or argv[0] not in {"check", "tags", "replay"} or (argv[0] == "replay" and len(argv) < 3):
        print(__doc__)
        return 2
    if argv[0] == "check":
        bad = 0
        for name in argv[1:]:
            mistakes = check(json.loads(Path(name).read_text(encoding="utf-8")))
            bad += bool(mistakes)
            print(f"{name}: " + ("ok" if not mistakes else f"{len(mistakes)} mistakes"))
            print("".join(f"  {m}\n" for m in mistakes), end="")
        return int(bad > 0)
    pack = load(argv[1])
    if argv[0] == "tags":
        for s in signals(pack):
            how = "" if (s.scale, s.offset) == (1.0, 0.0) else f"   raw * {s.scale:g} {s.offset:+g}"
            print(f"{s.tag:44} {s.station}.{s.sensor:24} {s.unit or ''}{how}")
    else:
        for t, values in replay(pack, argv[2]):
            print(t, json.dumps(values))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
