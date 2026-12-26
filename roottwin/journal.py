"""The journal: what happened, in order, by whom. Nobody can change an entry afterwards without breaking the chain.

    python -m roottwin.journal verify data/live/roottwin-line.db        # is every entry still as it was written?
    python -m roottwin.journal show   data/live/roottwin-line.db        # decisions and findings, without the readings

A shift with several players (roottwin/rooms.py) and a live plant (roottwin/live.py) are both nothing but a journal. Every
screen, and the agents that watch at night, read the same entries in the same order and work out the same state from them.
So one file gives shared screens, a restart without loss, and the audit trail.

Entry: {"n": 1.., "at": seconds since 1970, "who": name, "role": role, "a": {"do": ..}, "hash": ..}
hash = SHA-256 of the previous hash and of this entry without its hash. It shows a change, it does not prevent one: keep a
copy of the last hash somewhere else if you must prove that the end was not cut off.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path


def seal(before: str, entry: dict) -> str:
    text = json.dumps({k: entry[k] for k in ("n", "at", "who", "role", "a")}, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256((before + text).encode()).hexdigest()


class Journal:
    """In memory, or in an SQLite file when a path is given. Safe to use from several threads."""

    def __init__(self, path: str | Path | None = None):
        self._lock = threading.Lock()
        self._db = None
        self.entries: list[dict] = []
        if path is not None:
            Path(path).parent.mkdir(parents=True, exist_ok=True)
            self._db = sqlite3.connect(path, check_same_thread=False)
            self._db.execute("CREATE TABLE IF NOT EXISTS journal (n INTEGER PRIMARY KEY, at REAL, who TEXT, role TEXT, a TEXT, hash TEXT)")
            self.entries = [dict(n=n, at=at, who=who, role=role, a=json.loads(a), hash=h) for n, at, who, role, a, h in
                            self._db.execute("SELECT n, at, who, role, a, hash FROM journal ORDER BY n")]

    def __len__(self) -> int:
        return len(self.entries)

    @property
    def last(self) -> str:
        return self.entries[-1]["hash"] if self.entries else ""

    def add(self, a: dict, who: str, role: str, at: float | None = None) -> dict:
        with self._lock:
            entry = dict(n=len(self.entries) + 1, at=round(time.time() if at is None else at, 3), who=who, role=role, a=a)
            entry["hash"] = seal(self.last, entry)
            if self._db:
                with self._db:
                    self._db.execute("INSERT INTO journal VALUES (?,?,?,?,?,?)", (entry["n"], entry["at"], who, role, json.dumps(a, ensure_ascii=False), entry["hash"]))
            self.entries.append(entry)
            return entry

    def since(self, n: int) -> list[dict]:
        """Entries after number `n`."""
        return self.entries[max(0, n):]

    def broken(self) -> int | None:
        """Number of the first entry that does not fit the chain, None when everything is as it was written."""
        before = ""
        for i, e in enumerate(self.entries, 1):
            if e["n"] != i or e["hash"] != seal(before, e):
                return i
            before = e["hash"]
        return None

    def close(self) -> None:
        if self._db:
            self._db.close()


def lines(entries: list[dict]) -> Iterator[str]:
    """The audit trail for people: everything but the readings."""
    for e in entries:
        if e["a"].get("do") in {"read", "run"}:
            continue
        what = ", ".join(f"{k} {v if not isinstance(v, (dict, list)) else json.dumps(v, ensure_ascii=False)}" for k, v in e["a"].items() if k != "do")
        yield f"{e['n']:>7}  {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(e['at']))}  {e['who']} ({e['role']})  {e['a']['do']}  {what}"


def main(argv: list[str]) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if len(argv) != 2 or argv[0] not in {"verify", "show"} or not Path(argv[1]).is_file():
        print(__doc__)
        return 2
    j = Journal(argv[1])
    if argv[0] == "show":
        print("\n".join(lines(j.entries)))
        return 0
    bad = j.broken()
    print(f"{len(j)} entries, " + (f"intact. Last hash {j.last[:16]}..." if bad is None else f"entry {bad} was changed, added or removed"))
    return int(bad is not None)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
