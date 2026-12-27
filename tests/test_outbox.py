"""The outbox against our own stand-in of three systems. No real SAP, Maximo or MaintainX was ever asked."""
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import pytest

from roottwin.enterprise import outbox as ob

ROOT = Path(__file__).resolve().parents[1]

ORDER = {"key": "roottwin-line/7/PRS.bearing/stock|12|1", "approvedBy": "Lea", "title": "Press: swap the input bearing 6310, outer race spalling", "text": "Two signals drift.\nMärz \"quoted\"", "station": "PRS",
         "asset": "10000123", "start": "2026-12-28T14:00:00+01:00", "end": "2026-12-28T14:59:00+01:00", "minutes": 59, "priority": 2, "down": False}


class StandIn(BaseHTTPRequestHandler):
    """Remembers orders. `plan`: what to do with the next requests that create one."""
    orders: dict = {}
    plan: list = []
    seen: list = []
    token = "t1"

    def log_message(self, *_):
        pass

    def answer(self, status, body=None, headers=None):
        raw = b"" if body is None else json.dumps(body).encode()
        self.send_response(status)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)

    def do_HEAD(self):
        self.answer(200, None, {"X-CSRF-Token": self.token, "Set-Cookie": f"sap-XSRF={self.token}; Path=/"})

    def do_GET(self):
        q, path = parse_qs(urlsplit(self.path).query), unquote(self.path)
        self.seen.append(("GET", path))
        ref = next((r for r in self.orders if r in path), None)
        if "/workorders/external/" in path:
            return self.answer(200, {"workOrder": {"id": self.orders[ref]}}) if ref else self.answer(404, {"error": "not found"})
        if "MaintenanceNotification" in path:
            return self.answer(200, {"d": {"results": [{"MaintenanceNotification": self.orders[ref]}] if ref else []}})
        if "mxapiwodetail" in path:
            return self.answer(200, {"member": [{"wonum": self.orders[ref]}] if ref else []})
        return self.answer(200, [{"taskID": self.orders[ref]}] if ref and q else [])

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.seen.append(("POST", self.path, body, dict(self.headers)))
        if "sap/opu" in self.path and (self.headers.get("X-CSRF-Token") != self.token or f"sap-XSRF={self.token}" not in (self.headers.get("Cookie") or "")):
            return self.answer(403, {"error": "CSRF token validation failed"}, {"X-CSRF-Token": "Required"})
        do = self.plan.pop(0) if self.plan else "ok"
        if isinstance(do, int):
            return self.answer(do, {"error": "no"}, {"Retry-After": "7"} if do == 503 else {})
        ref = next(str(v) for v in body.values() if str(v).startswith("RT-"))
        if ref in self.orders and "sap/opu" not in self.path:
            return self.answer(409, {"error": "exists", "conflictingMxId": self.orders[ref]})
        self.orders[ref] = str(4711 + len(self.orders))
        if do == "lost":                                             # written down there, but the answer never comes
            time.sleep(0.7)
            return None
        n = self.orders[ref]
        return self.answer(201, {"d": {"MaintenanceNotification": n}} if "sap/opu" in self.path else {"wonum": n, "id": n, "taskID": n})


@pytest.fixture()
def there(monkeypatch):
    srv = ThreadingHTTPServer(("127.0.0.1", 0), StandIn)
    StandIn.orders, StandIn.plan, StandIn.seen, StandIn.token = {}, [], [], "t1"
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_port}"
    for k, v in dict(SAP_URL=base, SAP_USER="u", SAP_PASSWORD="p", MAXIMO_URL=base, MAXIMO_KEY="k", MAXIMO_SITE="BEDFORD", MAINTAINX_URL=base, MAINTAINX_TOKEN="t", LIMBLE_URL=base, LIMBLE_ID="i", LIMBLE_SECRET="s", LIMBLE_LOCATION="12", ATLAS_URL=base, ATLAS_KEY="k").items():
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(ob, "TIMEOUT", 0.35)
    yield StandIn
    srv.shutdown()


def box(tmp_path, name, **k):
    now = [1000.0]
    steps = []
    return ob.Outbox(tmp_path / f"{name}.db", ob.load(name, ROOT / "config" / "outbox"), clock=lambda: now[0], tell=steps.append, **k), now, steps


@pytest.mark.parametrize("name", ["sap-notification", "maximo", "maintainx", "limble"])
def test_the_answer_is_lost_and_still_there_is_one_order(tmp_path, there, name):
    there.plan[:] = ["lost"]
    b, now, steps = box(tmp_path, name)
    b.put(ORDER)
    b.put(ORDER)                                                     # a double click
    b.work()
    assert b.get(ORDER["key"])["state"] == "unsure" and len(there.orders) == 1
    b.work()                                                         # too early: nothing is sent
    assert sum(s[0] == "POST" for s in there.seen) == 1
    now[0] += 60
    b.work()
    r = b.get(ORDER["key"])
    assert (r["state"], r["remote"], len(there.orders)) == ("sent", "4711", 1), r
    assert sum(s[0] == "POST" for s in there.seen) == 1 and r["tested"] == "our own stand-in only"
    assert [s["state"] for s in steps] == ["sending", "unsure", "sent"] and steps[-1]["by"] == "Lea"


def test_sap_gets_what_it_wants(tmp_path, there):
    b, _, _ = box(tmp_path, "sap-notification")
    b.put(ORDER)
    b.work()
    _, path, body, head = next(s for s in there.seen if s[0] == "POST")
    assert path == "/sap/opu/odata/sap/API_MAINTNOTIFICATION/MaintenanceNotification" and len(body["NotificationText"]) == 40 and len(body["MaintNotifExtReferenceNumber"]) <= 20
    assert body["RequiredStartTime"] == "PT14H00M00S" and body["RequiredStartDate"] == "/Date(1798416000000)/" and body["TechObjIsEquipOrFuncnlLoc"] == "EAMS_EQUI" and body["MaintenanceObjectIsDown"] is False
    assert "requestid" not in {k.lower() for k in head} and b.get(ORDER["key"])["state"] == "sent"
    there.token = "t2"                                               # the session has ended: one 403, a new token, sent
    b.put({**ORDER, "key": "other", "asset": None})
    b.work()
    assert b.get("other")["state"] == "sent" and "TechObjIsEquipOrFuncnlLoc" not in there.seen[-1][2]


def test_busy_dead_and_refused(tmp_path, there):
    b, now, _ = box(tmp_path, "maintainx")
    there.plan[:] = [503, 400]
    b.put(ORDER)
    b.work()
    r = b.get(ORDER["key"])
    assert r["state"] == "waiting" and r["next"] >= now[0] + 7                    # as long as the system asked for
    now[0] += 1000
    b.work()
    assert b.get(ORDER["key"])["state"] == "refused"
    now[0] += 1e6
    assert b.work() == 0                                             # a clear no is not repeated
    b.again(ORDER["key"])
    b.work()
    assert b.get(ORDER["key"])["state"] == "sent"


def test_no_way_to_ask_means_no_second_try(tmp_path, there):
    there.plan[:] = ["lost"]
    b, now, _ = box(tmp_path, "atlas")
    b.put(ORDER)
    b.work()
    now[0] += 1000
    b.work()
    r = b.get(ORDER["key"])
    assert r["state"] == "look" and r["ref"] in r["why"] and len(there.orders) == 1


def test_a_crash_in_the_middle(tmp_path, there):
    b, _, _ = box(tmp_path, "maximo")
    b.put(ORDER)
    b.db.execute("UPDATE orders SET state = 'sending'")
    c, _, _ = box(tmp_path, "maximo")
    assert c.get(ORDER["key"])["state"] == "unsure"
    c.work()
    assert c.get(ORDER["key"])["state"] == "sent" and len(there.orders) == 1


def test_one_job_one_order(tmp_path, there):
    b, now, _ = box(tmp_path, "maintainx")
    b.put(ORDER)
    b.work()                                                          # the first plan has left the building
    second, third = {**ORDER, "key": "roottwin-line/7/8/900"}, {**ORDER, "key": "roottwin-line/7/9/950"}
    there.plan[:] = [503]
    b.put(second, [ORDER["key"]])
    assert b.get(ORDER["key"])["hold"] == "Replaced by a newer plan: stop it there too" and b.get(second["key"])["body"]["text"].startswith(f"Replaces {b.get(ORDER['key'])['ref']} (no. 4711). ")
    b.work()                                                          # they are busy: the second one is still here
    b.put(third, [ORDER["key"], second["key"]])
    assert b.get(second["key"])["state"] == "withdrawn" and b.get(second["key"])["hold"] == ""
    now[0] += 1000
    b.work()
    assert [r["state"] for r in b.all()] == ["sent", "withdrawn", "sent"] and len(there.orders) == 2
    assert box(tmp_path, "maintainx")[0].get(ORDER["key"])["hold"] == "Replaced by a newer plan: stop it there too"                 # known after a restart too


def test_the_cause_becomes_clearer(tmp_path, there):
    b, now, _ = box(tmp_path, "maximo")
    there.plan[:] = [503]
    b.put(ORDER)
    b.work()
    b.amend(ORDER["key"], "dragging brake")                             # it has not left yet: it leaves with the right cause
    now[0] += 1000
    b.work()
    sent = [s for s in there.seen if s[0] == "POST"][-1][2]
    assert sent["description_longdescription"].startswith("The cause is dragging brake by now. ") and b.get(ORDER["key"])["hold"] == "" and b.get(ORDER["key"])["state"] == "sent"
    b.amend(ORDER["key"], "worn seal")                                  # it is over there: a person has to change it
    assert b.get(ORDER["key"])["hold"] == "The cause is another one now, worn seal: change it there too" and len(there.orders) == 1


def test_nobody_approved_and_no_open_door(tmp_path, there, monkeypatch):
    b, _, _ = box(tmp_path, "maximo")
    with pytest.raises(ValueError, match="approvedBy"):
        b.put({**ORDER, "approvedBy": ""})
    monkeypatch.setenv("MAXIMO_URL", "http://maximo.example.com")
    with pytest.raises(ValueError, match="only https"):
        ob.Wire(b.mapping)
    monkeypatch.delenv("MAXIMO_KEY")
    monkeypatch.setenv("MAXIMO_URL", "https://maximo.example.com")
    with pytest.raises(LookupError, match="MAXIMO_KEY"):
        ob.Wire(b.mapping)


def test_unreachable_waits_with_growing_pauses(tmp_path, monkeypatch):
    monkeypatch.setattr(ob, "TRIES", 5)
    monkeypatch.setenv("MAINTAINX_URL", "http://127.0.0.1:9")
    monkeypatch.setenv("MAINTAINX_TOKEN", "t")
    b, now, _ = box(tmp_path, "maintainx")
    b.put(ORDER)
    pauses = []
    for _ in range(ob.TRIES):
        b.work()
        r = b.get(ORDER["key"])
        pauses.append(r["next"] - now[0])
        now[0] = r["next"]
    assert r["state"] == "look" and 2.5 <= pauses[0] <= 5 and max(pauses) <= ob.LONGEST and pauses[3] > pauses[0] and pauses[4] == 0        # given up: nothing is planned any more


def scripted(answers, seen):
    """A wire that answers from a list. What is in the list may also be a function, or an error."""
    def wire(send, _headers, body=None):
        seen.append((send.split(" ")[0], (body or {}).get("externalId") or send.rsplit("/", 1)[-1]))
        x = answers.pop(0) if answers else ob.Answer(201, {"id": 9})
        x = x() if callable(x) else x
        if isinstance(x, Exception):
            raise x
        return x
    return wire


def test_taken_back_while_another_one_hangs(tmp_path):
    seen, b = [], None
    old, new = {**ORDER, "key": "line/m/7/2/900"}, {**ORDER, "key": "line/m/7/3/400", "title": "A newer plan"}

    def slow():                                                       # twenty seconds without an answer. Meanwhile the lead approves a newer plan
        b.put(new, [old["key"]])
        return ob.Answer(201, {"id": 1})
    b, now, _ = box(tmp_path, "maintainx", wire=scripted([slow], seen))
    b.put({**ORDER, "key": "line/m/6/1/800"})
    b.put(old)
    b.work()
    b.work()
    assert [r["state"] for r in b.all()] == ["sent", "withdrawn", "sent"] and len(seen) == 2 and "Replaces" not in b.get(new["key"])["body"]["text"]


@pytest.mark.parametrize("why, left", [("Replaced by a newer plan: stop it there too", False), (None, True)])
def test_the_answer_was_lost_and_so_was_the_order(tmp_path, why, left):
    seen, answers = [], [ob.Answer(504), ob.Answer(404), ob.Answer(201, {"id": 5})]
    b, now, _ = box(tmp_path, "maintainx", wire=scripted(answers, seen))
    b.put(ORDER)
    b.work()
    assert b.hold(ORDER["key"], why) if why else b.amend(ORDER["key"], "worn seal") is None
    now[0] += 1000
    b.work()
    r = b.get(ORDER["key"])
    assert r["state"] == ("sent" if left else "withdrawn") and r["hold"] == "" and [s[0] for s in seen] == ["POST", "GET", "POST"][: 3 if left else 2]
    assert left is ("worn seal" in r["body"]["text"])


def test_one_bad_order_does_not_stop_the_others(tmp_path, monkeypatch):
    seen = []
    b, _, _ = box(tmp_path, "maintainx", wire=scripted([RuntimeError("something nobody thought of"), ob.Answer(201, {"id": 1})], seen))
    b.put(ORDER)
    b.put({**ORDER, "key": "line/m/8/1/1", "title": "Another"})
    b.work()
    assert [(r["state"], r["why"]) for r in b.all()] == [("unsure", "something nobody thought of"), ("sent", "")]

    monkeypatch.delenv("MAINTAINX_TOKEN", raising=False)              # nobody has filled in the password yet: the order says so and waits
    c = ob.Outbox(tmp_path / "c.db", ob.load("maintainx", ROOT / "config" / "outbox"), clock=lambda: 1000.0)
    c.put(ORDER)
    c.work()
    assert c.get(ORDER["key"])["state"] == "waiting" and "MAINTAINX_TOKEN" in c.get(ORDER["key"])["why"]


def test_an_answer_that_breaks_off(tmp_path, monkeypatch):
    class Half(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_):
            pass

        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(201)
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            self.wfile.write(b'1f\r\n{"id"')
            self.close_connection = True
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Half)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setenv("MAINTAINX_URL", f"http://127.0.0.1:{srv.server_port}")
    monkeypatch.setenv("MAINTAINX_TOKEN", "t")
    b, _, _ = box(tmp_path, "maintainx")
    b.put(ORDER)
    b.work()
    assert b.get(ORDER["key"])["state"] == "unsure" and "IncompleteRead" in b.get(ORDER["key"])["why"]
    srv.shutdown()


def test_numbers_pauses_and_a_second_try(tmp_path):
    b, now, _ = box(tmp_path, "maintainx", wire=scripted([ob.Answer(503, headers={"retry-after": "86400000"})], []))
    b.put(ORDER)
    with pytest.raises(ValueError, match="belongs to another order"):
        b.put({**ORDER, "title": "Conveyor: a new belt"})             # the agents have begun to count from one again
    b.work()
    assert b.get(ORDER["key"])["next"] <= now[0] + ob.ASKED
    a, _, _ = box(tmp_path, "atlas", wire=scripted([ob.Answer(400), ob.Answer(201, {"id": 3})], []))         # a system that cannot be asked
    a.put(ORDER)
    a.work()
    a.again(ORDER["key"])
    a.work()
    assert a.get(ORDER["key"])["state"] == "sent"
