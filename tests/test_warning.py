import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from roottwin import warning as w


@pytest.fixture(scope="module")
def data():
    return w.archive()


def test_packaged_input(data):
    assert data.x.shape == (200, 480, 6, 4)
    assert data.labels[102] == (266, [3])
    assert data.codes[102, 3] == "MOTOR_OVERCURRENT"
    assert data.labels[198] == (None, [])
    assert sum(label[0] is None for label in data.labels) == 63


def test_alarm():
    v = np.zeros((2, 30, 6))
    v[0, 17:19, 0] = 71
    v[0, 19, 1] = 98
    v[0, 20:23, 3] = 65
    v[0, 22:, 4] = 99
    assert w.first_alarm(v, 65) == [(23, 3), (None, None)]


@pytest.mark.parametrize("t,m,stop,roots,result", [
    (25, 0, 70, [0], "hit"), (24, 0, 70, [0], "early"), (50, 3, 70, [0], "wrong"),
    (70, 0, 70, [0], "miss"), (None, None, 70, [0], "miss"), (30, 1, None, [], "false"),
    (None, None, None, [], "clear"), (23, 2, 27, [1, 2], "multiple")])
def test_policy(t, m, stop, roots, result):
    assert w.outcome((stop, roots), t, m) == result


def test_prefix(data):
    for end in (16, 55, 169, 360):
        actual = w.scores(data.model, data.x[100:106, :end])
        np.testing.assert_allclose(actual, data.votes[100:106, :end])
    assert not data.votes[:, :15].any()


def test_all_thresholds(data):
    for threshold in range(5, 96, 5):
        evidence = data.evaluation(threshold)
        for i, split in enumerate(evidence["splits"]):
            for method in split.values():
                assert len(method["rows"]) == sum(method["counts"].values()) == 100
            for r in split["model"]["rows"]:
                assert (r["stop"], r["roots"]) == data.labels[i*100+r["id"]]


def test_protocol(data):
    app = FastAPI()
    app.include_router(w.router)
    client = TestClient(app)
    assert client.get("/warning/reveal/nope").status_code == 404
    assert client.post("/warning/scan/200").status_code == 404
    assert client.post("/warning/scan/1?threshold=0").status_code == 422
    for i in (0, 102, 157, 181, 195, 198):
        ref = client.get(f"/warning/reference/{i}").json()
        assert len(ref["sensors"]) == 15
        scan = client.post(f"/warning/scan/{i}").json()
        assert set(scan) == {"ticket","id","cut","minute","station","sensors","reference","votes","projection","threshold"}
        assert len(scan["sensors"]) == len(scan["votes"]) == (scan["minute"] or 480)
        assert ref["reference"] == scan["reference"]
        assert ref["sensors"] == scan["sensors"][:15]
        for k in range(4):
            response = client.get(f"/warning/challenge/{scan['ticket']}/{k}")
            if scan["minute"] is None:
                assert response.status_code == 404
                continue
            proof = response.json()
            assert min(proof["before"]) >= 65
            assert proof["still"] == (min(proof["after"]) >= 65)
        result = client.get("/warning/reveal/"+scan["ticket"]+"?station=7").json()
        assert result["station"] == scan["station"]
        assert result["sensors"][:scan["cut"]] == scan["sensors"]
        assert result["result"] == data.evaluation(65)["splits"][i//100]["model"]["rows"][i%100]["result"]


def test_routes(data):
    for m in range(6):
        assert "working" not in w.projection(m)[-1]["state"]
    for m, code in {(m, data.codes[i, m]) for i, (t, roots) in enumerate(data.labels) for m in roots}:
        plan = w.decision(m, code)
        assert plan["root"] == w.IDS[m]
        for key, route in plan["routes"].items():
            assert len(route["parts"]) == plan["horizon"] + 1
            assert route["route"][0] == key
            assert route["route"][-1] == plan["root"]
