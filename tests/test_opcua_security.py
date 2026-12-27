"""Encrypted OPC UA: only known programs with a known person, and only a lead writes."""
import asyncio
import shutil
import socket
import sys

import pytest
from asyncua import Client, Server, ua

from roottwin import auth
from roottwin.enterprise import security as sec


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_only_known_programs_with_a_known_user_and_observers_cannot_write(tmp_path, monkeypatch):
    monkeypatch.setattr(sec, "PKI", tmp_path)
    monkeypatch.setattr(auth, "COST", 2 ** 10)
    monkeypatch.setenv("PW", "the right one")
    out, log, people = {}, [], auth.People(tmp_path / "people.json")
    people.add("tom", "technician", "the right one")
    people.add("lea", "lead", "the right one")

    async def go():
        ccert, _ = await sec.own("client", sec.CLIENT, [sec.Use.CLIENT_AUTH])
        scert, _ = await sec.own("server", sec.SERVER, [sec.Use.SERVER_AUTH])
        shutil.copy(scert, tmp_path / "trusted" / "server.der")
        url, srv = f"opc.tcp://127.0.0.1:{port()}/rt/", Server()
        await srv.init()
        srv.set_endpoint(url)
        idx = await srv.register_namespace("urn:test")
        speed = await srv.nodes.objects.add_variable(idx, "SpeedFactor", 1.0)
        await speed.set_writable()

        async def attempt(name, src, write=False):
            c = Client(url, timeout=4)
            try:
                await sec.secure(c, {"endpoint": url, "password_env": "PW", **src})
                async with c:
                    node = c.get_node(speed.nodeid)
                    v = await node.read_value()
                    if write:
                        await node.write_value(ua.DataValue(ua.Variant(0.7, ua.VariantType.Double)))
                    out[name] = f"ok, read {v}" + (", wrote" if write else "")
            except Exception as e:                                   # noqa: BLE001
                out[name] = f"refused: {type(e).__name__} {str(e)[:70]}"

        await sec.lock(srv, people, log.append)
        async with srv:
            await attempt("program not trusted yet", {"security": "Basic256Sha256", "user": "tom"})
            shutil.copy(ccert, tmp_path / "trusted" / "client.der")
            srv.set_certificate_validator(await sec.trusted(sec.V.PEER_CLIENT))
            await attempt("no encryption", {})
            await attempt("wrong password", {"security": "Basic256Sha256", "user": "tom", "password_env": "PATHEXT" if sys.platform == "win32" else "PATH"})
            await attempt("nobody", {"security": "Basic256Sha256"})
            await attempt("admin", {"security": "Basic256Sha256", "user": "admin"})
            await attempt("technician reads", {"security": "Basic256Sha256", "user": "tom"})
            await attempt("technician writes", {"security": "Basic256Sha256", "user": "tom"}, True)
            await attempt("lead writes", {"security": "Aes256Sha256RsaPss", "user": "lea"}, True)
    asyncio.run(go())
    for bad in ("program not trusted yet", "no encryption", "wrong password", "nobody", "admin", "technician writes"):
        assert out[bad].startswith("refused"), (bad, out[bad])
    assert out["technician reads"].startswith("ok") and out["lead writes"].startswith("ok")
    assert [x["ok"] for x in log].count(True) == 3 and {"do": "login", "by": "opcua", "name": "admin", "ok": False} in log
    with pytest.raises(ValueError, match="without encryption"):
        asyncio.run(sec.secure(Client("opc.tcp://127.0.0.1:1"), {"endpoint": "x", "user": "tom"}))
