"""The live simulator and every bundled jury choice must tell the same story."""
import json
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from roottwin.futures import CASES, HORIZON, infer, router, simulate

REPLAY = json.loads((Path(__file__).parents[1] / "frontend/src/futures/replay.json").read_text())


@pytest.mark.parametrize("case", CASES)
def test_branches(case):
    data = simulate(case)
    assert data == REPLAY[case]
    root = data["diagnosis"]["root"]
    assert root == CASES[case][0]
    ids = set(data["readings"])
    assert set(data["diagnosis"]["explained"]) == ids - {root}
    assert all(row["cadence"] == 0 for row in data["readings"].values())
    assert set(data["routes"]) == ids
    for first, result in data["routes"].items():
        assert result["route"] == ([root] if first == root else [first, root])
        assert len(result["parts"]) == HORIZON + 1
        assert result["parts"][0] == 0
        assert result["parts"] == sorted(result["parts"])
        assert result["parts"][result["firstGood"] - 1:result["firstGood"] + 1] == [0, 1]
        phases = [p["phase"] for p in result["phases"]]
        assert ("inspect" in phases) == (first != root)
        assert phases.index("loto") < phases.index("repair") < phases.index("running")
        assert result["down"] < result["firstGood"]
        if first != root:
            assert result["down"] > data["routes"][root]["down"]
            assert result["parts"][-1] < data["routes"][root]["parts"][-1]


def test_inference_follows_signals():
    readings = simulate("A")["readings"]
    readings["M3"], readings["M5"] = readings["M5"], readings["M3"]
    assert infer(readings)["root"] == "M5"


def test_local_endpoint():
    app = FastAPI()
    app.include_router(router)
    with TestClient(app) as client:
        assert client.get("/futures/A").json() == REPLAY["A"]
        assert client.get("/futures/unknown").status_code == 404
