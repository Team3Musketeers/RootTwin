"""Records what the page "The Last Warning" asks our server for, so that it also runs on a web host without Python.

    python scripts/bake_replay.py                 # a dozen shifts, one or two of each result
    python scripts/bake_replay.py all             # all 200 shifts (about 25 MB, the GitHub Pages workflow does this)
    python scripts/bake_replay.py 102 117 164     # chosen shifts

Writes frontend/public/replay/warning/<shift>.json and evidence.json (not in Git: made again in a minute). The numbers are
those of the live server, nothing is retouched: the same functions are called with the same threshold.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from roottwin import warning  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "frontend" / "public" / "replay" / "warning"
THRESHOLD, FIRST = 65, 102          # what the page starts with


def dump(name: str, data) -> int:
    text = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
    (OUT / name).write_text(text, encoding="utf-8")
    return len(text)


def shift(i: int) -> dict:
    scan = warning.scan(i, THRESHOLD)
    tests = [warning.challenge(scan["ticket"], k) for k in range(len(warning.CHANNELS))] if scan["minute"] is not None else []
    reveal = warning.reveal(scan["ticket"])
    ticket = f"shift-{i}"           # the server draws a random one: the recording needs a name that lasts
    return dict(threshold=THRESHOLD, reference=warning.reference(i), scan={**scan, "ticket": ticket}, challenge=tests, reveal={**reveal, "ticket": ticket})


def chosen(args: list[str]) -> list[int]:
    if args == ["all"]:
        return list(range(warning.COUNT))
    if args:
        return [int(a) for a in args]
    rows = warning.archive().evaluation(THRESHOLD)["splits"][1]["model"]["rows"]      # held-out shifts only
    ids, seen = [FIRST], {}
    for r in rows:
        n = r["id"] + warning.TRAIN
        if n != FIRST and seen.get(r["result"], 0) < (4 if r["result"] == "hit" else 2):
            seen[r["result"]] = seen.get(r["result"], 0) + 1
            ids.append(n)
    return sorted(ids)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    ids = chosen(sys.argv[1:])
    size = sum(dump(f"{i}.json", shift(i)) for i in ids)
    size += dump("evidence.json", {str(t): warning.archive().evaluation(t) for t in range(5, 96, 5)})
    size += dump("index.json", dict(threshold=THRESHOLD, shifts=ids))
    print(f"{len(ids)} shifts and the evidence of {warning.COUNT}: {size / 1e6:.1f} MB in {OUT}")


if __name__ == "__main__":
    main()
