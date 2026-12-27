"""Login and roles: no default password, every role only its own work, guessing gets slow, nothing readable is stored."""
import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from roottwin import auth


@pytest.fixture
def people(tmp_path, monkeypatch):
    p = auth.People(tmp_path / "live" / "people.json")
    monkeypatch.setattr(auth, "people", p)
    monkeypatch.setattr(auth, "COST", 2 ** 10)
    return p


def client(address: str) -> TestClient:
    a = FastAPI()
    a.include_router(auth.router)

    @a.post("/do/{what}")
    def do(what: str, request: Request):
        return dict(who=auth.need(request, what).name)

    async def asgi(scope, receive, send):
        await a({**scope, "client": (address, 1)}, receive, send)
    return TestClient(asgi, base_url="http://127.0.0.1:8040")


def test_without_people_only_this_computer_gives_orders(people, monkeypatch):
    here, there = client("127.0.0.1"), client("192.168.1.9")
    assert here.post("/do/approve").json() == {"who": "this computer"}
    assert there.post("/do/approve").status_code == 403 and there.post("/do/see").status_code == 200
    assert here.post("/do/approve", headers={"origin": "http://127.0.0.1:8040"}).status_code == 200
    assert here.post("/do/approve", headers={"origin": "https://example.org"}).status_code == 403                # another website in the same browser
    assert here.post("/do/approve", headers={"host": "example.org"}).status_code == 403                         # a name that points to this computer
    monkeypatch.setenv("ROOTTWIN_OPEN", "1")                                                                     # a simulated plant in a container
    assert there.post("/do/approve").status_code == 200


def test_roles_do_their_own_work_only(people):
    people.add("amal", "technician", "a long secret 1")
    people.add("lea", "lead", "a long secret 2")
    c = client("127.0.0.1")
    assert c.post("/do/see").status_code == 401                                     # from now on also this computer has to log in
    assert c.post("/auth/login", json={"name": "amal", "password": "wrong"}).status_code == 401
    r = c.post("/auth/login", json={"name": "amal", "password": "a long secret 1"})
    assert r.json()["role"] == "technician" and "httponly" in r.headers["set-cookie"].lower() and "samesite=strict" in r.headers["set-cookie"].lower()
    assert c.post("/do/finish").json() == {"who": "amal"} and c.post("/do/approve").status_code == 403
    assert not {"approve", "ceiling"} & auth.MAY["technician"] and not {"start", "finish"} & (auth.MAY["lead"] | auth.MAY["manager"])
    c.post("/auth/logout")
    assert c.post("/do/see").status_code == 401 and c.get("/auth/me").json()["name"] is None


def test_guessing_gets_slow_and_old_sessions_end(people):
    people.add("amal", "technician", "a long secret 1")
    for i in range(auth.TRIES):
        with pytest.raises(PermissionError, match="wrong"):
            people.login("amal", "guess", now=100.0 + i)
    with pytest.raises(PermissionError, match="Wait"):
        people.login("amal", "a long secret 1", now=106.0)                           # even the right one has to wait now
    token = people.login("amal", "a long secret 1", now=106.0 + auth.PAUSE)
    assert people.who(token, now=200.0).name == "amal" and people.who(token, now=200.0 + auth.HOURS * 3600) is None
    assert people.who("x" * 43) is None and people.who(None) is None


def test_nothing_readable_is_stored(people):
    people.add("amal", "technician", "a long secret 1")
    text = people.path.read_text()
    assert "secret" not in text and people.login("amal", "a long secret 1") not in text
    for bad in (("max", "boss", "a long secret 1"), ("max", "everything", "a long secret 1"), ("max", "lead", "short")):
        with pytest.raises(ValueError):
            people.add(*bad)


def test_who_is_out_is_out_at_once(people):
    people.add("tom", "lead", "a long secret 3")
    people.add("lea", "lead", "a long secret 2")
    c = client("127.0.0.1")
    for change in (lambda: auth.People(people.path).remove("tom"), lambda: auth.People(people.path).add("tom", "viewer", "a long secret 3"), lambda: auth.People(people.path).add("tom", "lead", "another secret 4")):
        people.add("tom", "lead", "a long secret 3")
        assert c.post("/auth/login", json={"name": "tom", "password": "a long secret 3"}).status_code == 200 and c.post("/do/approve").status_code == 200
        change()                                                                     # the command line, while the server runs
        assert c.post("/do/approve").status_code == 401
    assert people.remove("nobody of this name") is False


def test_a_typo_now_and_then_locks_nobody_out(people):
    people.add("amal", "technician", "a long secret 1")
    people.add("lea", "lead", "a long secret 2")
    for day in range(60):                                                            # one computer in the control room, one typo a day
        with pytest.raises(PermissionError, match="wrong"):
            people.login("amal", "a long secrte 1", "10.0.0.5", now=86_400.0 * day)
        people.login("lea", "a long secret 2", "10.0.0.5", now=86_400.0 * day + 5)
    for i in range(auth.TRIES * 4):                                                  # but one address that tries many names does get slow
        with pytest.raises(PermissionError, match="wrong"):
            people.login(f"name{i}", "guess", "10.0.0.6", now=1e7 + i)
    with pytest.raises(PermissionError, match="Wait"):
        people.login("lea", "a long secret 2", "10.0.0.6", now=1e7 + 30)


def test_a_cookie_is_not_enough_for_a_foreign_page(people, monkeypatch):
    people.add("lea", "lead", "a long secret 2")
    c = client("127.0.0.1")
    c.post("/auth/login", json={"name": "lea", "password": "a long secret 2"})
    assert c.post("/do/approve", headers={"origin": "http://127.0.0.1:8040"}).status_code == 200
    assert c.post("/do/approve", headers={"origin": "http://127.0.0.1:9999"}).status_code == 403                 # another program on the same computer
    monkeypatch.setenv("ROOTTWIN_ORIGIN", "https://plant.example.com")
    assert c.post("/do/approve", headers={"origin": "https://plant.example.com"}).status_code == 200
