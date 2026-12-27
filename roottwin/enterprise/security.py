"""Encrypted OPC UA in both directions: certificates, users, roles. Used by connector.py (client) and opcua_server.py (server).

    python -m roottwin.enterprise.security        # makes the keys of this computer: data/live/pki/own/{client,server}.{pem,der}

Trust is given by hand, as in every OPC UA product: copy the .der of the other side into data/live/pki/trusted/. Nothing in
this folder belongs into Git. The people are those of roottwin/auth.py: a lead may write a speed, everybody else may read.
"""
from __future__ import annotations

import asyncio
import logging
import os
import socket
from pathlib import Path

from asyncua import Client, Server, ua
from asyncua.crypto.cert_gen import setup_self_signed_certificate
from asyncua.crypto.permission_rules import SimpleRoleRuleset, User, UserRole
from asyncua.crypto.security_policies import SecurityPolicyAes256Sha256RsaPss, SecurityPolicyBasic256Sha256
from asyncua.crypto.truststore import TrustStore
from asyncua.crypto.validator import CertificateValidator, CertificateValidatorOptions as V
from cryptography.x509.oid import ExtendedKeyUsageOID as Use

from roottwin.auth import People, people as known

log = logging.getLogger("roottwin.opcua")
PKI = Path(os.getenv("ROOTTWIN_PKI", Path(__file__).resolve().parents[2] / "data" / "live" / "pki"))
CLIENT, SERVER = "urn:roottwin:connector", "urn:roottwin:digital-twin"
POLICY = {"Basic256Sha256": SecurityPolicyBasic256Sha256, "Aes256Sha256RsaPss": SecurityPolicyAes256Sha256RsaPss}


async def own(name: str, uri: str, use: list) -> tuple[Path, Path]:
    """Certificate and key of this program, made on the first call, renewed when they have run out."""
    folder = PKI / "own"
    folder.mkdir(parents=True, exist_ok=True)
    (PKI / "trusted").mkdir(exist_ok=True)
    cert, key = folder / f"{name}.der", folder / f"{name}.pem"
    await setup_self_signed_certificate(key, cert, uri, socket.gethostname(), use, {"organizationName": "RootTwin"})
    if os.name != "nt":
        key.chmod(0o600)
    return cert, key


async def trusted(peer: V) -> CertificateValidator:
    store = TrustStore([PKI / "trusted"], [])
    await store.load()
    return CertificateValidator(V.TRUSTED_VALIDATION | peer, store)


async def secure(client: Client, src: dict) -> None:
    """Call before connect(). src["security"]: Basic256Sha256, Aes256Sha256RsaPss or none; src["user"]: name, its password in the environment."""
    policy = src.get("security", "none")
    if policy != "none":
        client.application_uri = CLIENT
        cert, key = await own("client", CLIENT, [Use.CLIENT_AUTH])
        await client.set_security(POLICY[policy], cert, key, mode=ua.MessageSecurityMode.SignAndEncrypt)
        client.certificate_validator = await trusted(V.PEER_SERVER)
    if src.get("user"):
        if policy == "none":
            raise ValueError(f"{src['endpoint']}: a password without encryption can be read by everybody")
        client.set_user(src["user"])
        client.set_password(os.environ[src.get("password_env", "OPCUA_PASSWORD")])


# ------------------------------------------------------------------ server
class Users:
    """The people of roottwin/auth.py. OPC UA knows no more than names here: nobody is an admin from outside."""

    def __init__(self, people: People, tell=lambda _e: None):
        self.people, self.tell = people, tell

    def get_user(self, iserver, username=None, password=None, certificate=None) -> User | None:
        p = self.people.check(username or "", password or "")
        self.tell(dict(do="login", by="opcua", name=username or "nobody", ok=p is not None))
        return User(role=UserRole.User, name=f"{p.name}:{'writes' if p.role == 'lead' else 'reads'}") if p else None


class ReadOnlyUnlessLead(SimpleRoleRuleset):
    """asyncua knows User and Admin. One more line is needed: who may write or call (Observer and Operator in OPC UA part 3, 4.9.2)."""
    ACTS = {ua.NodeId(ua.ObjectIds.WriteRequest_Encoding_DefaultBinary), ua.NodeId(ua.ObjectIds.CallRequest_Encoding_DefaultBinary)}

    def check_validity(self, user, action_type_id, body):
        if action_type_id in self.ACTS and not (user.name or "").endswith(":writes"):
            log.warning("%s may read, not write", user.name or "somebody")
            return False
        return super().check_validity(user, action_type_id, body)


async def lock(server: Server, people: People | None = None, tell=lambda _e: None) -> None:
    """Call after init() and before start: only encrypted sessions of known programs with a known person."""
    await server.set_application_uri(SERVER)
    cert, key = await own("server", SERVER, [Use.SERVER_AUTH])
    await server.load_certificate(str(cert))
    await server.load_private_key(str(key))
    server.set_security_policy([ua.SecurityPolicyType.Basic256Sha256_SignAndEncrypt, ua.SecurityPolicyType.Aes256Sha256RsaPss_SignAndEncrypt], permission_ruleset=ReadOnlyUnlessLead())
    server.set_identity_tokens([ua.UserNameIdentityToken])
    server.set_certificate_validator(await trusted(V.PEER_CLIENT))
    server.iserver.allow_remote_admin = False
    server.iserver.user_manager = Users(people or known, tell)


async def make() -> None:
    print(*await own("client", CLIENT, [Use.CLIENT_AUTH]), *await own("server", SERVER, [Use.SERVER_AUTH]), sep="\n")


if __name__ == "__main__":
    asyncio.run(make())
