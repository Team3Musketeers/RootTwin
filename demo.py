"""Run both RootTwin presentations from a source checkout, without Docker."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import venv

ROOT = Path(__file__).resolve().parent
ENV = ROOT / ".demo-venv"
PYTHON = ENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
WEB = ROOT / "frontend"
DIST = WEB / "dist"
REQUIREMENTS = ROOT / "requirements-demo.txt"


def run(*args, cwd=ROOT):
    subprocess.run(args, cwd=cwd, check=True)


def digest(paths):
    result = hashlib.sha256()
    for path in sorted(paths):
        result.update(path.relative_to(ROOT).as_posix().encode())
        result.update(path.read_bytes())
    return result.hexdigest()


def matches(file, value):
    return file.is_file() and file.read_text().strip() == value


def prepare():
    stamp = ENV / "installed.txt"
    key = digest([REQUIREMENTS])
    if not PYTHON.is_file() or not matches(stamp, key):
        if not PYTHON.is_file():
            print("Creating a separate demo environment...", flush=True)
            venv.create(ENV, with_pip=True)
        print("Installing demo dependencies...", flush=True)
        run(PYTHON, "-m", "pip", "install", "--disable-pip-version-check",
            "--only-binary=:all:", "-r", REQUIREMENTS)
        stamp.write_text(key)
    manifests = [WEB / "package-lock.json", WEB / "package.json"]
    files = [p for folder in ("src", "public") for p in (WEB / folder).rglob("*") if p.is_file()]
    key = digest(files + manifests + [WEB / "index.html", WEB / "vite.config.ts", WEB / "tsconfig.json"])
    stamp = ENV / "built.txt"
    if not matches(stamp, key) or not (DIST / "index.html").exists():
        npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
        if not npm:
            raise RuntimeError("Install Node.js 22 or 24 with npm, then reopen the terminal.")
        lock = ENV / "npm.txt"
        if not (WEB / "node_modules/vite").is_dir() or (lock.is_file() and not matches(lock, digest(manifests))):
            print("Installing frontend packages...", flush=True)
            run(npm, "ci", "--no-audit", "--no-fund", cwd=WEB)
            lock.write_text(digest(manifests))
        print("Building the local frontend...", flush=True)
        run(npm, "run", "build", cwd=WEB)
        stamp.write_text(key)


def check():
    from roottwin.futures import CASES, simulate
    from roottwin.warning import archive
    data = archive()
    for name in CASES:
        simulate(name)
    for i in range(200):
        scan = data.observe(i, 65)
        result = data.reveal(i, scan["minute"], scan["station"])
        if result["sensors"][:scan["cut"]] != scan["sensors"]:
            raise RuntimeError(f"Released readings changed on shift {i}")
        row = data.evaluation(65)["splits"][i//100]["model"]["rows"][i%100]
        if result["result"] != row["result"]:
            raise RuntimeError(f"Evidence mismatch on shift {i}")
    for asset in ("hdri/industrial_pipe_and_valve_01_1k.hdr", "models/sketchfab/cnc/cnc.glb",
                  "models/robots/kr16_2/base_link.dae", "models/robots/kr120r2500pro/base_link.dae"):
        if not (DIST / asset).is_file():
            raise RuntimeError("Missing asset: " + asset)
    print("Ready. Checked 200 shifts, three Two Futures incidents and core 3D assets.")
    print("Held-out results at 65:", data.evaluation(65)["splits"][1]["model"]["counts"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="prepare, verify and exit")
    parser.add_argument("--futures", action="store_true", help="open One Fault, Two Futures first")
    parser.add_argument("--port", type=int)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        raise RuntimeError("Use 64-bit Python 3.11 or 3.12.")
    if not (ROOT / "roottwin/sim_v1_demo.npz").is_file():
        raise RuntimeError("Incomplete checkout. Restore roottwin/sim_v1_demo.npz from Git.")
    if Path(sys.prefix).resolve() != ENV.resolve():
        prepare()
        run(PYTHON, ROOT / "demo.py", *sys.argv[1:])
        return
    if args.check:
        check()
        return
    from roottwin.futures import main as serve
    sys.argv = ["roottwin.futures", "--port", str(args.port or (8016 if args.futures else 8026))]
    if not args.futures:
        sys.argv.append("--warning")
    if not args.no_browser:
        sys.argv.append("--open")
    serve()


if __name__ == "__main__":
    os.chdir(ROOT)
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (RuntimeError, OSError, subprocess.CalledProcessError) as error:
        print(f"Demo could not start. {error}\nSee docs/LAST_WARNING.md for setup.", file=sys.stderr)
        sys.exit(1)
