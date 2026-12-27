"""Rooms: one shift on several screens. The lead at the laptop, the technician with a phone at the machine.

    GET  /rooms                            can phones reach this computer, and at which address?
    POST /rooms        {"setup": {...}}    -> {"code": "KRZT", "key": "..."}
    GET  /rooms/KRZT/stream?name=Amal&from=0[&key=...]                       server-sent events, the browser reconnects by itself
              {"t": "hello", "you": 3, "seat": "...", "setup": {...}, "acts": [what happened after `from`]}
              {"t": "act", "n": 12, "who": "Amal", "a": {"do": "report", "worn": true}}
              {"t": "people", "people": [{"id": 3, "name": "Amal", "desk": "technician"}], "clock": 3}
    POST /rooms/KRZT   {"seat": "...", "a": {"do": ...}}  or  {"seat": "...", "desk": "technician"}

The server puts the acts in order and hands them to everybody, itself it knows nothing of the game: each device plays the same
shift from the same acts (frontend/src/ops/shared.ts). One device gives the clock. When it leaves, the next one takes over.
Rooms live in memory and are forgotten after six quiet hours. Plain HTTP on purpose: the demo server needs no package for it.
"""
from __future__ import annotations

import asyncio
import itertools
import json
import os
import secrets
import socket as net
import time

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from roottwin.journal import Journal

router = APIRouter()
LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ"           # without I, L, O: they look like 1 and 0
ROOMS, SETUP, MESSAGE, QUIET, ENTRIES, SEATS = 40, 400_000, 4_000, 6 * 3600, 60_000, 12
# what an act may look like: name -> fields with their types. Anything else is refused.
ACTS: dict[str, dict[str, type | tuple]] = {
    "run": {"minutes": int}, "pace": {"value": (int, float)}, "next": {},
    "approve": {"case": int, "option": str}, "decline": {"case": int, "why": str},
    "check": {"who": str, "comp": int, "tool": str, "case": (int, type(None))}, "sensor": {"case": int, "who": str},
    "lock": {"step": int}, "skip": {}, "swapped": {}, "report": {"worn": bool},
    "risk": {"value": (int, float)}, "ceiling": {"value": int},
    "speed": {"station": int, "value": (int, float)}, "backup": {"station": int, "on": bool}, "buy": {"part": str},
}
CAN: dict[str, dict[str, type | tuple]] = {"report": {"other": str}}             # fields that an act may have
DESKS = {"manager", "lead", "technician"}


def fault(a, acts=ACTS) -> str | None:
    """Why this act is refused, None when its form is right."""
    if not isinstance(a, dict) or a.get("do") not in acts:
        return "unknown act"
    fields, more = acts[a["do"]], CAN.get(a["do"], {})
    if not {"do", *fields} <= set(a) or set(a) - {"do", *fields, *more}:
        return "wrong fields"
    for k, v in a.items():
        kind = {"do": str, **fields, **more}[k]
        if not isinstance(v, kind) or (isinstance(v, bool) and kind is not bool) or (isinstance(v, str) and len(v) > 200) or (isinstance(v, float) and v != v):
            return f"wrong {k}"
    return None


class Room:
    def __init__(self, setup: dict):
        self.setup, self.key, self.journal = setup, secrets.token_urlsafe(16), Journal()
        self.people: dict[int, dict] = {}                                    # id -> {id, name, desk}
        self.seats: dict[str, int] = {}                                      # secret of a device -> id
        self.out: dict[int, asyncio.Queue] = {}                              # per device: a slow one never stalls the others
        self.clock: int | None = None
        self.used, self._ids = time.monotonic(), itertools.count(1)

    def tell(self, msg: dict, only: int | None = None) -> None:
        for pid, q in list(self.out.items()):
            if only in (None, pid):
                try:
                    q.put_nowait(msg)
                except asyncio.QueueFull:                                   # stopped reading: it comes back and asks for the rest
                    self.out.pop(pid, None)
                    q.get_nowait()
                    q.put_nowait(None)

    def join(self, name: str, key: str) -> tuple[int, str, asyncio.Queue]:
        pid, seat, q = next(self._ids), secrets.token_urlsafe(12), asyncio.Queue(maxsize=2000)
        self.seats[seat] = pid
        self.people[pid], self.out[pid] = dict(id=pid, name=name, desk="lead" if key == self.key else "technician"), q
        if key == self.key or self.clock is None:
            self.clock = pid
        return pid, seat, q

    def leave(self, pid: int) -> None:
        self.people.pop(pid, None)
        self.out.pop(pid, None)
        self.seats = {k: v for k, v in self.seats.items() if v != pid}
        if self.clock == pid:
            self.clock = next(iter(self.people), None)
        self.shown()

    def shown(self) -> None:
        self.tell(dict(t="people", people=list(self.people.values()), clock=self.clock))

    def take(self, pid: int, a) -> str | None:
        self.used = time.monotonic()
        why = fault(a) or ("only one device gives the clock" if a["do"] == "run" and pid != self.clock else None) or ("this shift is full" if len(self.journal) >= ENTRIES else None)
        if why is None:
            p = self.people[pid]
            e = self.journal.add(a, p["name"], p["desk"])
            self.tell(dict(t="act", n=e["n"], who=e["who"], a=a))
        return why


rooms: dict[str, Room] = {}


def address() -> str | None:
    """This computer in the local network. Nothing is sent: connecting a UDP socket only picks the way out."""
    with net.socket(net.AF_INET, net.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))                                      # an address that is reserved for documentation
            ip = s.getsockname()[0]
        except OSError:
            return None
    return None if ip.startswith("127.") else ip


@router.get("/rooms")
def about() -> dict:
    """`phones`: the server listens to the network (started with --phones), not only to this computer."""
    return dict(phones=os.getenv("ROOTTWIN_HOST", "127.0.0.1") not in {"127.0.0.1", "localhost"}, address=address())


@router.post("/rooms")
async def create(request: Request) -> dict:
    body = await request.body()
    if len(body) > SETUP:
        raise HTTPException(413, "this plant is too big for a room")
    try:
        setup = json.loads(body)["setup"]
    except (ValueError, KeyError, TypeError) as e:
        raise HTTPException(422, "setup is missing") from e
    now = time.monotonic()
    for code in [c for c, r in rooms.items() if now - r.used > QUIET and not r.people]:
        del rooms[code]
    if len(rooms) >= ROOMS:
        raise HTTPException(503, "too many open rooms, try again later")
    code = next(c for c in iter(lambda: "".join(secrets.choice(LETTERS) for _ in range(4)), None) if c not in rooms)
    rooms[code] = Room(setup)
    return dict(code=code, key=rooms[code].key)


def find(code: str) -> Room:
    room = rooms.get(code.upper())
    if room is None:
        raise HTTPException(404, "There is no room with this code.")
    return room


@router.get("/rooms/{code}/stream")
async def stream(request: Request, code: str, name: str = "", key: str = "") -> StreamingResponse:
    room, before = find(code), request.headers.get("last-event-id") or request.query_params.get("from", "0")
    if len(room.people) >= SEATS:
        raise HTTPException(409, "This room is full.")
    seen = int(before) if before.isdigit() else 0

    async def feed():
        pid, seat, q = room.join(" ".join(name.split())[:24] or "Guest", key)
        try:
            past = [dict(n=e["n"], who=e["who"], a=e["a"]) for e in room.journal.since(seen)]       # no await since join(): what comes later is in the queue
            room.shown()
            yield event(dict(t="hello", you=pid, seat=seat, setup=room.setup if not seen else None, acts=past), past[-1]["n"] if past else None)
            quiet = 0
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), 1)
                except TimeoutError:
                    if await request.is_disconnected():
                        return
                    quiet += 1
                    if quiet % 10 == 0:
                        yield ": here\n\n"                                      # shows a dead line to both sides
                    continue
                if msg is None:
                    return
                yield event(msg, msg.get("n"))
        finally:
            room.leave(pid)
    return StreamingResponse(feed(), media_type="text/event-stream", headers={"cache-control": "no-store", "x-accel-buffering": "no"})


def event(msg: dict, n: int | None = None) -> str:
    return (f"id: {n}\n" if n else "") + f"data: {json.dumps(msg, separators=(',', ':'))}\n\n"


@router.post("/rooms/{code}")
async def act(code: str, request: Request) -> dict:
    room, body = find(code), await request.body()
    try:
        msg = json.loads(body) if len(body) <= MESSAGE else None
    except ValueError:
        msg = None
    pid = room.seats.get(msg.get("seat", "")) if isinstance(msg, dict) else None
    if pid is None:
        raise HTTPException(403, "this device is not in the room")
    if msg.get("desk") in DESKS:
        room.people[pid]["desk"] = msg["desk"]
        room.shown()
        return {}
    why = room.take(pid, msg.get("a"))
    if why:
        raise HTTPException(422, why)
    return {}
