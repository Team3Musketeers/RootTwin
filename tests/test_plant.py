"""Plant packs: every pack in the repository is right, mistakes are named, and raw values come out in normal units."""
import asyncio
import copy
import json
import re
import socket
from pathlib import Path

import pytest

from roottwin.plant import ROOT, check, load, main, replay, signals

PACKS = sorted((ROOT / "config" / "plants").glob("*.json"))
BOTTLING = ROOT / "config" / "plants" / "bottling-plant.json"


@pytest.mark.parametrize("path", PACKS, ids=lambda p: p.stem)
def test_every_pack_is_right(path: Path):
    pack = load(path)
    assert pack["id"] == path.stem and pack["illustrative"] is True       # invented values must say so
    assert signals(pack)


@pytest.mark.parametrize("break_it, says", [
    (lambda p: p.pop("money"), "'money' is a required property"),
    (lambda p: p["stations"][0].update(cycleSec=0), "stations.0.cycleSec"),
    (lambda p: p["stations"][0]["drive"][0].update(type="flux capacitor"), "stations.0.drive.0.type"),
    (lambda p: p["signals"][0].update(on="FIL.turbine"), '"FIL.turbine" is not in this plant'),
    (lambda p: p["crew"][0].update(shift="Sunday"), 'there is no shift called "Sunday"'),
    (lambda p: p["stations"][1].update(id=p["stations"][0]["id"]), "is used twice"),
    (lambda p: [c.update(authorised=False) for c in p["crew"]], "nobody is authorised"),
    (lambda p: p["stations"][0].update(units=2, need=3), "needs 3 machines but only 2 installed"),
])
def test_mistakes_are_named(break_it, says):
    pack = copy.deepcopy(load(BOTTLING))
    break_it(pack)
    assert any(says in m for m in check(pack)), check(pack)


def test_browser_and_server_know_the_same_checks():
    """pack.ts has the same cross-checks: a sentence added in one place has to be added in the other."""
    ts = (ROOT / "frontend" / "src" / "ops" / "pack.ts").read_text(encoding="utf-8")
    py = (ROOT / "roottwin" / "plant.py").read_text(encoding="utf-8")
    for sentence in ["is used twice", "installed", "is not in this plant", "there is no shift called", "nobody is authorised to lock a machine out"]:
        assert sentence in ts and sentence in py, sentence


def test_a_recording_comes_out_in_normal_units(tmp_path: Path, capsys):
    pack = load(BOTTLING)
    s = pack["signals"][0]
    s.update(scale=0.1, offset=-1.0)
    log = tmp_path / "log.csv"
    log.write_text(f'Zeit;{s["tag"]};Unbekannt\n08:00;91,0;5\n08:05;No data;6\n', encoding="utf-8")
    rows = list(replay(pack, log))
    assert rows[0] == ("08:00", {f"{s['on']}.{s['measures']}": pytest.approx(8.1)}) and rows[1] == ("08:05", {})
    assert main(["check", str(BOTTLING)]) == 0 and "ok" in capsys.readouterr().out


def test_the_samples_for_the_adapter_are_real_csv():
    for path in (ROOT / "config" / "samples").glob("*.csv"):
        assert len(path.read_text(encoding="utf-8").splitlines()) > 10, path
        assert not re.search(r"@|\b\d{10,}\b", path.read_text(encoding="utf-8"))          # no people, no real addresses


def test_the_connector_reads_a_whole_pack():
    pytest.importorskip("asyncua")
    from asyncua import Server, ua
    from roottwin.enterprise.connector import expand, run
    published, tags = [], json.loads(BOTTLING.read_text(encoding="utf-8"))["signals"]
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]

    async def go():
        plc = Server()
        await plc.init()
        plc.set_endpoint(f"opc.tcp://127.0.0.1:{port}/plc/")
        idx = await plc.register_namespace("urn:plant")
        for t in tags:
            await plc.nodes.objects.add_variable(ua.NodeId(t["tag"], idx), t["tag"], float(t["normal"]))
        async with plc:
            cfg = {"line": "line1", "sources": {"opcua": [{"endpoint": f"opc.tcp://127.0.0.1:{port}/plc/", "period_s": 0.1, "pack": "config/plants/bottling-plant.json", "prefix": f"ns={idx};s="}]}}
            stop = asyncio.Event()
            task = asyncio.create_task(run(cfg, publish=lambda t, b: published.append((t, b)), stop=stop, period=0.2))
            for _ in range(60):
                await asyncio.sleep(0.1)
                if any(t == "factory/bottling-plant/PKR/telemetry" for t, _ in published):
                    break
            stop.set()
            await task

    asyncio.run(go())
    last = {t: b["sensors"] for t, b in published}
    assert last["factory/bottling-plant/FIL/telemetry"]["bearing.vibration"] == pytest.approx(1.9)
    assert last["factory/bottling-plant/PKR/telemetry"]["cycle"] == pytest.approx(3)
    mapped = expand({"sources": {"mqtt": [{"pack": "config/plants/water-station.json", "prefix": "plant/"}]}})["sources"]["mqtt"]
    assert all(m["topic"].startswith("plant/") and m["line"] == "water-station" for m in mapped)
