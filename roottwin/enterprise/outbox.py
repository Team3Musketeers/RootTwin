"""The outbox: approved work orders leave the building once, and only once.

    python -m roottwin.enterprise.outbox show data/live/bottling-plant.outbox.db

An order is written down before anything is sent, so a crash or a dead network loses nothing. Which system gets it, and how
its fields are called, is one mapping file (config/outbox/*.yaml): no code per system. Rules:

  1. Nothing is sent without the name of the person who approved it. The agents may prepare, never send.
  2. Twice is worse than late. When the answer never came, the order may exist: first ask the system for our reference, then
     send again. A system that cannot be asked is not asked twice, a person looks (state "look").
  3. A clear no (400, 404, 422...) is never repeated. A person reads the reason and corrects the mapping or the order.
  4. Addresses and passwords come from the environment, never from the browser and never into the log.

  5. One job, one order. A newer plan takes the place of the older one: what has not left yet is taken back, what has left is
     marked, and the new order names the number it replaces. Taking it back over there is up to a person.

States: ready -> sent, or ready -> waiting (try again later), unsure (ask first), look (a person has to), refused, withdrawn.
`tested` in the mapping file says against what a mapping was tried. All files in this repository: our own stand-in only.
"""
from __future__ import annotations

import base64
import hashlib
import http.client
import json
import os
import random
import re
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timezone
from http.cookiejar import CookieJar
from pathlib import Path
from typing import Any, Callable

import yaml

FIRST, LONGEST, TRIES, TIMEOUT = 5.0, 900.0, 12, 20.0            # seconds: first pause, longest pause; 12 tries are about two hours
ASKED = 6 * 3600.0                                               # the longest pause that another system may ask for
CAUSE = "The cause is another one now"                           # a note that leaves the order as it is
LATER, MAYBE = {408, 425, 429, 503}, {500, 502, 504}             # come back later; it may have happened
NEEDS = ("key", "approvedBy", "title", "text", "station", "start", "end", "minutes")


def reference(key: str) -> str:
    """Our number in their system: 15 characters, so it fits the 20 of SAP (QMEL-REFNUM)."""
    return "RT-" + base64.b32encode(hashlib.sha256(key.encode()).digest())[:12].decode()


# ------------------------------------------------------------------ mapping files
def _env(text: str) -> str:
    def put(m: re.Match) -> str:
        name, _, default = m[1].partition(":-")
        value = os.getenv(name, default)
        if not value and ":-" not in m[1]:
            raise LookupError(f"{name} is not set")
        return value
    return re.sub(r"\$\{([^}]+)\}", put, text)


def _shape(value: Any, how: str) -> Any:
    kind, _, arg = how.partition(" ")
    if kind == "cut":
        return str(value)[: int(arg)]
    if kind == "int":
        return int(value)
    if kind == "map":
        table = dict(p.split("=", 1) for p in arg.split())
        return table.get(str(value), table.get("*", value))
    t = datetime.fromisoformat(str(value))
    if kind == "unix":
        return int(t.timestamp()) * (1000 if arg == "ms" else 1)
    if kind == "utc":
        return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if kind == "odata":                                            # OData V2: day as /Date(ms)/ at midnight, time as PT14H00M00S, both in plant time
        return f"PT{t:%H}H{t:%M}M{t:%S}S" if arg == "time" else f"/Date({int(datetime(t.year, t.month, t.day, tzinfo=timezone.utc).timestamp()) * 1000})/"
    raise ValueError(f"unknown shape {how!r}")


def fill(template: Any, order: dict) -> Any:
    """{field} or {field|shape}. A value that is only a placeholder keeps its type, and is left out when the order has none."""
    if isinstance(template, dict):
        return {k: v for k, v in ((k, fill(v, order)) for k, v in template.items()) if v is not None}
    if isinstance(template, list):
        return [v for v in (fill(x, order) for x in template) if v is not None]
    if not isinstance(template, str):
        return template
    template = _env(template)

    def one(m: re.Match) -> Any:
        name, *shapes = m[1].split("|")
        value = name[1:] if name.startswith("=") else order.get(name)          # {=text|shape}: a fixed value, for example from the environment
        for how in shapes:
            value = None if value is None else _shape(value, how)
        return value
    whole = re.fullmatch(r"\{([^{}]+)\}", template)
    return one(whole) if whole else re.sub(r"\{([^{}]+)\}", lambda m: "" if one(m) is None else str(one(m)), template)


def pick(answer: Any, path: str) -> Any:
    for step in path.split("."):
        if isinstance(answer, list):
            answer = answer[int(step)] if step.isdigit() and int(step) < len(answer) else None
        else:
            answer = answer.get(step) if isinstance(answer, dict) else None
        if answer is None:
            return None
    return answer


# ------------------------------------------------------------------ the wire
@dataclass
class Answer:
    """What came back. status 0: nothing did. `reached`: the request may have arrived. Header names in small letters."""
    status: int
    body: Any = None
    headers: dict[str, str] = field(default_factory=dict)
    why: str = ""
    reached: bool = True

    def __str__(self) -> str:
        return self.why or f"HTTP {self.status}"


class _Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_a, **_k):                          # a moved address is a mistake in the mapping, not a place to send orders to
        return None


class Wire:
    """One system: address, login, cookies. Only the standard library."""

    def __init__(self, mapping: dict):
        self.base = _env(mapping["base"]).rstrip("/")
        host = urllib.parse.urlsplit(self.base)
        if host.scheme != "https" and host.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise ValueError(f"{host.scheme}://{host.hostname}: only https leaves this computer")
        self.login: dict[str, str] = {}
        kind, *args = mapping.get("auth", "none").split()
        args = [_env(a) for a in args]
        if kind == "basic":
            self.login["Authorization"] = "Basic " + base64.b64encode(":".join(args).encode()).decode()
        elif kind == "bearer":
            self.login["Authorization"] = f"Bearer {args[0]}"
        elif kind == "header":                                      # auth: header x-api-key ${KEY}
            self.login[args[0]] = args[1]
        self._open = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()), _Stay())      # SAP: the token only counts together with its cookie

    def __call__(self, send: str, headers: dict, body: Any = None) -> Answer:
        method, _, path = send.partition(" ")
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode()
        head = {"Accept": "application/json", **({"Content-Type": "application/json"} if data else {}), **self.login, **{k: str(v) for k, v in headers.items()}}
        req = urllib.request.Request(self.base + urllib.parse.quote(path, safe="/:?&=$;,'()%*@+"), data=data, headers=head, method=method)
        try:
            with self._open.open(req, timeout=TIMEOUT) as r:
                return Answer(r.status, _json(r.read(1_000_000)), _small(r.headers))
        except urllib.error.HTTPError as e:
            return Answer(e.code, _json(e.read(100_000)), _small(e.headers))
        except urllib.error.URLError as e:                           # refused or no such host: it never arrived. A timeout while waiting: perhaps it did
            return Answer(0, why=str(e.reason), reached=isinstance(e.reason, TimeoutError))
        except (TimeoutError, OSError, http.client.HTTPException) as e:            # also an answer that breaks off in the middle
            return Answer(0, why=str(e) or type(e).__name__, reached=True)


def _small(headers: Any) -> dict[str, str]:
    return {k.lower(): v for k, v in (headers or {}).items()}


def _json(raw: bytes) -> Any:
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return raw[:300].decode(errors="replace")


# ------------------------------------------------------------------ the box
class Outbox:
    def __init__(self, path: str | Path, mapping: dict, wire: Callable[..., Answer] | None = None, clock: Callable[[], float] = time.time, tell: Callable[[dict], None] | None = None):
        self.mapping, self.clock, self.tell = mapping, clock, tell or (lambda _e: None)          # tell: every step into the journal
        self._wire, self._token = wire, ""
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.execute("CREATE TABLE IF NOT EXISTS orders (key TEXT PRIMARY KEY, ref TEXT, state TEXT, tries INT, next REAL, remote TEXT, why TEXT, made REAL, body TEXT)")
        self.db.execute("CREATE TABLE IF NOT EXISTS holds (key TEXT PRIMARY KEY, why TEXT)")
        self.db.execute("UPDATE orders SET state = 'unsure' WHERE state = 'sending'")             # the computer stopped in the middle

    @property
    def wire(self) -> Callable[..., Answer]:
        self._wire = self._wire or Wire(self.mapping)
        return self._wire

    def put(self, order: dict, instead_of: list[str] | tuple[str, ...] = ()) -> dict:
        """Writes an approved order down. The same key again changes nothing: a double click is one order.
        `instead_of`: keys of older orders for the same job, see rule 5."""
        missing = [k for k in NEEDS if not order.get(k)]
        if missing:
            raise ValueError("missing: " + ", ".join(missing))
        there = []
        for key in instead_of:
            if key != order["key"] and self.hold(key, "Replaced by a newer plan: stop it there too"):
                old = self.get(key)
                there.append(old["ref"] + (f" (no. {old['remote']})" if old["remote"] else ""))
        if there:
            order = {**order, "text": f"Replaces {', '.join(there)}. {order['text']}"}
        if not self.db.execute("INSERT OR IGNORE INTO orders VALUES (?,?,'ready',0,0,NULL,'',?,?)", (order["key"], reference(order["key"]), self.clock(), json.dumps(order, ensure_ascii=False))).rowcount:
            known = self.get(order["key"])["body"]
            if (known["title"], known["start"]) != (order["title"], order["start"]):              # two different jobs under one number: never swallow one
                raise ValueError(f"the number {order['key']} belongs to another order: {known['title']}")
        return self.get(order["key"])

    def hold(self, key: str, why: str) -> bool:
        """This order should not be carried out. True: it is out there, or may be, and a person has to stop it there."""
        if self.db.execute("UPDATE orders SET state = 'withdrawn', why = ? WHERE key = ? AND state IN ('ready', 'waiting', 'refused')", (why, key)).rowcount:
            return False
        if self.db.execute("SELECT 1 FROM orders WHERE key = ? AND state != 'withdrawn'", (key,)).fetchone() is None:
            return False
        self.db.execute("INSERT OR IGNORE INTO holds VALUES (?, ?)", (key, why))
        return True

    def amend(self, key: str, cause: str) -> None:
        """The same work for another reason. What is still here says so by itself, what has left is marked for a person."""
        r = self.get(key)
        if r["state"] in {"ready", "waiting", "unsure", "refused"}:
            r["body"]["text"] = f"The cause is {cause} by now. {r['body']['text']}"
            self.db.execute("UPDATE orders SET body = ? WHERE key = ?", (json.dumps(r["body"], ensure_ascii=False), key))
        if r["state"] in {"unsure", "sending", "sent", "look"}:
            self.db.execute("INSERT OR REPLACE INTO holds VALUES (?, ?)", (key, f"{CAUSE}, {cause}: change it there too"))

    def get(self, key: str) -> dict:
        return next(r for r in self.all() if r["key"] == key)

    def all(self) -> list[dict]:
        names = ("key", "ref", "state", "tries", "next", "remote", "why", "made", "body")
        held = dict(self.db.execute("SELECT key, why FROM holds"))
        return [{**dict(zip(names, r)), "body": json.loads(r[8]), "hold": held.get(r[0], ""), "system": self.mapping["system"], "tested": self.mapping.get("tested", "never")} for r in self.db.execute("SELECT * FROM orders ORDER BY made")]

    def again(self, key: str) -> None:
        """A person looked, or corrected the mapping: try once more. What was refused is not there. What may be there is asked for first,
        and where nobody can be asked the person has looked."""
        state = "unsure" if self.mapping.get("find") else "ready"
        self.db.execute("UPDATE orders SET state = CASE state WHEN 'refused' THEN 'ready' ELSE ? END, tries = 0, next = 0 WHERE key = ? AND state IN ('refused', 'look')", (state, key))

    def work(self) -> int:
        """Sends what is due. Call it every second or so from one thread. Returns how many orders it touched. Whatever goes wrong with one
        order is written to that order, and the next one has its turn."""
        due = [r for r in self.all() if r["state"] in {"ready", "waiting", "unsure"} and r["next"] <= self.clock()]
        for r in due:
            try:
                self._one(r)
            except sqlite3.Error:                                     # nothing can be written down: then nothing may be sent either
                raise
            except Exception as e:                                    # noqa: BLE001 - a missing password, a mapping that does not fit
                state = next((x["state"] for x in self.all() if x["key"] == r["key"]), "")
                if state in {"ready", "waiting", "unsure", "sending"}:
                    self._later(r, "unsure" if state in {"unsure", "sending"} else "waiting", str(e) or type(e).__name__)
        return len(due)

    def _take(self, r: dict) -> bool:
        """This order goes out now, if it still may: somebody can have taken it back since the list was read."""
        if self.db.execute("UPDATE orders SET state = 'sending' WHERE key = ? AND state = ?", (r["key"], r["state"])).rowcount != 1:
            return False
        r["body"] = self.get(r["key"])["body"]                        # it may say something new by now
        self.tell(dict(do="outbox", order=r["ref"], system=self.mapping["system"], state="sending", result="open", why="", remote=None, by=r["body"]["approvedBy"]))
        return True

    # -------------------------------------------------------------- one order
    def _set(self, r: dict, state: str, why: str = "", remote: str | None = None, pause: float = 0.0) -> None:
        self.db.execute("UPDATE orders SET state = ?, why = ?, remote = COALESCE(?, remote), tries = ?, next = ? WHERE key = ?", (state, why[:300], remote, r["tries"], self.clock() + pause, r["key"]))
        self.tell(dict(do="outbox", order=r["ref"], system=self.mapping["system"], state=state, result="ok" if state == "sent" else "open" if state in {"waiting", "unsure", "sending"} else "failed", why=why[:300], remote=remote, by=r["body"]["approvedBy"]))

    def _later(self, r: dict, state: str, why: str, wait: str | None = None) -> None:
        if r["tries"] >= TRIES:
            return self._set(r, "look", f"{why}. Given up after {TRIES} tries")
        pause = min(LONGEST, FIRST * 2 ** (r["tries"] - 1)) * random.uniform(0.5, 1.0)
        self._set(r, state, why, pause=max(pause, min(ASKED, float(wait))) if wait and wait.isdigit() else pause)

    def _headers(self, fields: dict) -> dict:
        return {**fill(self.mapping.get("headers", {}), fields), **({self.mapping["token"]["header"]: self._token} if self._token else {})}

    def _fetch(self) -> None:
        t = self.mapping.get("token")
        if t:
            a = self.wire(t["from"], {t["header"]: "Fetch"})
            self._token = a.headers.get(t["header"].lower(), "")

    def _find(self, r: dict, fields: dict) -> tuple[bool, str | None, Answer | None]:
        """(could be asked, number in their system or None, answer)"""
        f = self.mapping.get("find")
        if not f:
            return False, None, None
        a = self.wire(fill(f["send"], fields), {k: v for k, v in self._headers(fields).items() if k in {"properties"}})
        if a.status == 404:
            return True, None, a
        if a.status != 200:
            return False, None, a
        x = pick(a.body, f["id"])
        return True, None if x is None else str(x), a

    def _one(self, r: dict) -> None:
        m, r["tries"], wire = self.mapping, r["tries"] + 1, self.wire          # without an address or a password it ends here, before anything is on its way
        more = {"ref": r["ref"], "guid": hashlib.sha256(r["key"].encode()).hexdigest()[:32], "made": datetime.fromtimestamp(r["made"], timezone.utc).isoformat(timespec="seconds")}
        fields = {**r["body"], **more}
        if r["state"] == "unsure":
            asked, known, a = self._find(r, fields)
            if known:
                return self._set(r, "sent", "it had arrived after all", known)
            if not asked:
                return self._later(r, "unsure", f"cannot ask for {r['ref']}: {a}") if a is not None and (a.status == 0 or a.status in LATER | MAYBE) else self._set(r, "look", f"it may have arrived: look for {r['ref']} in {m['system']}")
            why = self.get(r["key"])["hold"]                          # it never arrived
            if why:
                self.db.execute("DELETE FROM holds WHERE key = ?", (r["key"],))
            if why and not why.startswith(CAUSE):                     # and in the meantime somebody has taken it back
                return self._set(r, "withdrawn", why)
        if m.get("token") and not self._token:
            self._fetch()
        fill(m["create"]["body"], fields), fill(m["create"]["send"], fields), self._headers(fields)            # a mapping that does not fit shows now
        if not self._take(r):
            return None
        fields = {**r["body"], **more}
        a = wire(fill(m["create"]["send"], fields), self._headers(fields), fill(m["create"]["body"], fields))
        if a.status == 403 and m.get("token") and str(a.headers.get(m["token"]["header"].lower(), "")).lower() == "required":
            self._fetch()                                             # the token has run out: a new one, once
            a = wire(fill(m["create"]["send"], fields), self._headers(fields), fill(m["create"]["body"], fields))
        if 200 <= a.status < 300:
            x = pick(a.body, m["create"]["id"]) or a.headers.get("location")
            return self._set(r, "sent", "" if x else "no number in the answer", None if x is None else str(x))
        if a.status in m["create"].get("double", []):                 # their own guard against doubles
            _, known, _ = self._find(r, fields)
            return self._set(r, "sent", "it was there already", known or str(pick(a.body, m["create"].get("doubleId", "id")) or "") or None)
        if a.status == 0:
            return self._later(r, "unsure" if a.reached else "waiting", a.why)
        if a.status in LATER | MAYBE:
            return self._later(r, "waiting" if a.status in LATER else "unsure", f"HTTP {a.status}", a.headers.get("retry-after"))
        self._set(r, "refused", f"HTTP {a.status}: {json.dumps(a.body, ensure_ascii=False)[:240]}")


def load(name: str, folder: str | Path = Path(__file__).resolve().parents[2] / "config" / "outbox") -> dict:
    m = yaml.safe_load((Path(folder) / f"{name}.yaml").read_text(encoding="utf-8"))
    for k in ("system", "tested", "docs", "base", "create"):
        if k not in m:
            raise ValueError(f"{name}.yaml: {k} is missing")
    return m


if __name__ == "__main__":
    import sys

    if len(sys.argv) != 3 or sys.argv[1] != "show" or not Path(sys.argv[2]).is_file():
        raise SystemExit(__doc__)
    for row in sqlite3.connect(sys.argv[2]).execute("SELECT ref, state, tries, remote, why, body FROM orders ORDER BY made"):
        print(*row[:3], row[3] or "-", json.loads(row[5])["title"], row[4], sep="  ")
