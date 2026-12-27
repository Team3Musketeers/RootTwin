"""Does RootTwin start on a computer that has never seen it? Used by .github/workflows/fresh-computer.yml, works anywhere.

    python scripts/fresh_check.py live 8040 live.log   # after Start-Live-Plant: page, agents, controller over OPC UA, an answer of a person, work orders
    python scripts/fresh_check.py room 8026            # after Start-Control-Room: page and its files

Waits up to fifteen minutes for the first start, which installs packages and builds the page. Only the standard library.
"""
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

KIND, PORT, LOG = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3]) if len(sys.argv) > 3 else None
BASE, T0 = f"http://127.0.0.1:{PORT}", time.time()


def ask(path: str, body: dict | None = None, timeout: float = 10):
    req = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(), headers={"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.headers.get("content-type", ""), r.read()


def wait(what: str, look, seconds: float):
    end, why = time.time() + seconds, None
    while time.time() < end:
        if LOG and LOG.is_file() and "Demo could not start" in LOG.read_text(encoding="utf-8", errors="replace"):          # it has given up: so do we
            raise SystemExit(f"{what}: the start file gave up, see its output")
        try:
            x = look()
            if x:
                print(f"{time.time() - T0:6.0f} s  {what}: {x if isinstance(x, str) else 'yes'}", flush=True)
                return x
        except (OSError, ValueError, KeyError) as e:
            why = e
        time.sleep(2)
    raise SystemExit(f"{what}: not within {seconds:.0f} seconds ({why})")


def page() -> str:
    """The page and every file it asks for first."""
    kind, html = ask("/?ops=live" if KIND == "live" else "/?ops")
    files = re.findall(r'(?:src|href)="(\.?/?assets/[^"]+)"', html.decode())
    if "html" not in kind or not files:
        return ""
    return f"{len(files)} files, {sum(len(ask('/' + f.lstrip('./'))[1]) for f in files) // 1024} KB"


wait("the page is there", page, 900)
if KIND == "live":
    about = wait("the agents run and the controller speaks", lambda: (lambda a: a if a["on"] and a["watching"] and a["silent"] is not None and a["silent"] < 10 else None)(json.loads(ask("/live")[1])) and "yes", 120)
    seen, rows, end = 0, 0, time.time() + 30
    with urllib.request.urlopen(BASE + "/live/stream", timeout=20) as r:
        for line in r:
            if line.startswith(b"data: "):
                m = json.loads(line[6:])
                if m["k"] == "state":
                    seen, rows = seen + 1, rows + len(m["rows"]["times"])
            if time.time() > end or seen > 40:
                break
    print(f"{time.time() - T0:6.0f} s  {seen} states with {rows} rows of readings came to the page", flush=True)
    if seen < 5 or rows < 5:
        raise SystemExit("too little comes in")
    ask("/live/act", {"a": {"do": "ceiling", "value": 2}})
    print(f"{time.time() - T0:6.0f} s  a decision of a person is accepted; maintenance system connected: {json.loads(ask('/live/orders')[1])['connected']}", flush=True)
print("RootTwin starts on this computer.")
