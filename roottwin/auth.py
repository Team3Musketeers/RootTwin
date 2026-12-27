"""Who may do what on a live plant (roottwin/live.py). The game needs no login.

    python -m roottwin.auth add amal technician        # asks for the password, it is never shown
    python -m roottwin.auth list
    python -m roottwin.auth remove amal

People live in data/live/people.json, which is not in Git: name, role, and an scrypt hash of the password. There is no
password from the factory: as long as nobody is entered, the server takes orders only from the computer it runs on.
Each role may do as little as its work needs (least privilege, IEC 62443-3-3 SR 2.1). Lockout and repair are bound to the
person: a technician signs as himself or herself, never for a colleague.
"""
from __future__ import annotations

import getpass
import hashlib
import hmac
import json
import os
import secrets
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

FILE = Path(os.getenv("ROOTTWIN_PEOPLE", Path(__file__).resolve().parents[1] / "data" / "live" / "people.json"))
WATCH = {"see"}
TECHNICIAN = WATCH | {"send", "answer", "explain", "settle", "start", "finish", "sensor", "broke", "arrived"}
LEAD = WATCH | {"approve", "decline", "send", "settle", "normal", "arrived", "broke", "import", "outbox"}
MANAGER = WATCH | {"risk", "ceiling", "import", "audit"}
MAY = {"viewer": WATCH, "technician": TECHNICIAN, "lead": LEAD | {"audit"}, "manager": MANAGER, "agents": WATCH | {"say", "order"},
       "everything": TECHNICIAN | LEAD | MANAGER}               # this computer, as long as nobody is entered
HOURS, TRIES, PAUSE = 10, 5, 30                                  # a shift with its handover; wrong passwords before a pause (s) that doubles
COOKIE = "roottwin"
COST = 2 ** 15                                                   # scrypt with r = 8, p = 3: 32 MB and a quarter of a second for each guess (OWASP)


def digest(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=COST, r=8, p=3, maxmem=2 ** 26, dklen=32)


@dataclass(frozen=True)
class Person:
    name: str
    role: str

    def may(self, what: str) -> bool:
        return what in MAY[self.role]


class People:
    def __init__(self, path: Path = FILE):
        self.path = path
        self._sessions: dict[str, tuple[Person, float]] = {}     # hash of the token -> who, until when
        self._wrong: dict[str, tuple[int, float]] = {}           # name or address -> wrong tries, blocked until

    def all(self) -> dict[str, dict]:
        return json.loads(self.path.read_text(encoding="utf-8")) if self.path.is_file() else {}

    def _save(self, people: dict) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        new = self.path.with_suffix(".new")
        new.write_text(json.dumps(people, indent=1), encoding="utf-8")
        os.replace(new, self.path)

    def add(self, name: str, role: str, password: str) -> None:
        if role not in MAY or role == "everything":
            raise ValueError(f"role must be one of {', '.join(r for r in MAY if r != 'everything')}")
        if len(password) < 10:
            raise ValueError("the password needs at least 10 characters")
        salt = secrets.token_bytes(16)
        self._save({**self.all(), name: dict(role=role, salt=salt.hex(), hash=digest(password, salt).hex())})

    def remove(self, name: str) -> None:
        self._save({k: v for k, v in self.all().items() if k != name})
        self._sessions = {k: v for k, v in self._sessions.items() if v[0].name != name}

    def check(self, name: str, password: str) -> Person | None:
        """The person, if the password is right. An unknown name takes as long as a known one."""
        p = self.all().get(name)
        ok = hmac.compare_digest(digest(password, bytes.fromhex(p["salt"]) if p else b"nobody"), bytes.fromhex(p["hash"]) if p else bytes(32))
        return Person(name, p["role"]) if ok and p else None

    def login(self, name: str, password: str, address: str = "", now: float | None = None) -> str:
        """A token for the cookie. Raises PermissionError with a sentence for the person."""
        now = time.monotonic() if now is None else now
        for key in (f"n:{name}", f"a:{address}"):
            if self._wrong.get(key, (0, 0.0))[1] > now:
                raise PermissionError(f"Too many tries. Wait {self._wrong[key][1] - now:.0f} seconds.")
        p = self.check(name, password)
        if p is None:
            for key, tries in ((f"n:{name}", TRIES), (f"a:{address}", TRIES * 4)):
                n = self._wrong.get(key, (0, 0.0))[0] + 1
                self._wrong[key] = (n, now + PAUSE * 2 ** min(6, n - tries) if n >= tries else 0.0)
            raise PermissionError("Name or password is wrong.")
        self._wrong.pop(f"n:{name}", None)
        token = secrets.token_urlsafe(32)
        self._sessions = {k: v for k, v in self._sessions.items() if v[1] > now}
        self._sessions[self._key(token)] = (p, now + HOURS * 3600)
        return token

    @staticmethod
    def _key(token: str) -> str:
        return hashlib.sha256(token.encode()).hexdigest()

    def who(self, token: str | None, now: float | None = None) -> Person | None:
        p, until = self._sessions.get(self._key(token or ""), (None, 0.0))
        return p if until > (time.monotonic() if now is None else now) else None

    def logout(self, token: str | None) -> None:
        self._sessions.pop(self._key(token or ""), None)


people = People()
router = APIRouter(prefix="/auth")


def person(request: Request) -> Person | None:
    """Who asks. Without any person entered: this computer may do everything, all others may look."""
    if people.all():
        return people.who(request.cookies.get(COOKIE))
    return Person("this computer", "everything") if here(request) else Person("guest", "viewer")


def here(request: Request) -> bool:
    """Asked from this computer, and by a page of this server: another website in the same browser must not give orders to a plant.
    ROOTTWIN_OPEN=1 trusts everybody. It is for a simulated plant in a container or a codespace; live.py takes it back for a real one."""
    if os.getenv("ROOTTWIN_OPEN") == "1":
        return True
    host, origin = request.headers.get("host", ""), request.headers.get("origin")
    local = request.client is not None and request.client.host in {"127.0.0.1", "::1"} and urlsplit(f"//{host}").hostname in {"127.0.0.1", "localhost", "::1"}
    return local and (origin is None or urlsplit(origin).netloc == host)


def need(request: Request, what: str) -> Person:
    """The person, if he or she may do this. 401: please log in. 403: not with this role."""
    p = person(request)
    if p is None:
        raise HTTPException(401, "Please log in.")
    if not p.may(what):
        raise HTTPException(403, f"This is not for the role {p.role}.")
    return p


class Login(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    password: str = Field(min_length=1, max_length=200)


@router.post("/login")
def login(body: Login, request: Request, response: Response) -> dict:
    try:
        token = people.login(body.name, body.password, request.client.host if request.client else "")
    except PermissionError as e:
        raise HTTPException(401, str(e)) from e
    response.set_cookie(COOKIE, token, max_age=HOURS * 3600, httponly=True, samesite="strict", secure=request.url.scheme == "https")
    return me_of(people.who(token))


@router.post("/logout")
def logout(request: Request, response: Response) -> dict:
    people.logout(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE)
    return {}


@router.get("/me")
def me(request: Request) -> dict:
    return me_of(person(request))


def me_of(p: Person | None) -> dict:
    return dict(name=p.name, role=p.role, may=sorted(MAY[p.role])) if p else dict(name=None, role=None, may=[])


def main(argv: list[str]) -> int:
    if argv[:1] == ["list"]:
        print("\n".join(f"{n:20} {p['role']}" for n, p in people.all().items()) or "nobody yet: only this computer may give orders")
        return 0
    if len(argv) == 2 and argv[0] == "remove":
        people.remove(argv[1])
        return 0
    if len(argv) == 3 and argv[0] == "add":
        first = getpass.getpass("Password (10 characters or more): ")
        if first != getpass.getpass("Again: "):
            print("The two are not the same.")
            return 1
        try:
            people.add(argv[1], argv[2], first)
        except ValueError as e:
            print(e)
            return 1
        print(f"{argv[1]} may log in as {argv[2]}.")
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
