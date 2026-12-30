"""Run both RootTwin presentations from a source checkout, without Docker."""
import argparse
import hashlib
import json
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
LIVE = ROOT / "requirements-live.txt"
VOICE = ROOT / "requirements-voice.txt"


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


def prepare(live=False):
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
    stamp = ENV / "live.txt"
    if live and not matches(stamp, digest([REQUIREMENTS, LIVE])):
        print("Installing what the live plant needs (OPC UA)...", flush=True)
        run(PYTHON, "-m", "pip", "install", "--disable-pip-version-check",
            "--only-binary=:all:", "-r", REQUIREMENTS, "-r", LIVE)
        stamp.write_text(digest([REQUIREMENTS, LIVE]))
    # a language model may put the answers of the agents into words. Without credentials nobody needs the package, and without the
    # package everything else runs
    stamp = ENV / "voice.txt"
    if any(os.getenv(v) for v in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE")) and not matches(stamp, digest([VOICE])):
        print("Installing what the voice of the agents needs...", flush=True)
        try:
            run(PYTHON, "-m", "pip", "install", "--disable-pip-version-check", "--only-binary=:all:", "-r", REQUIREMENTS, "-r", VOICE)
            stamp.write_text(digest([VOICE]))
        except subprocess.CalledProcessError:
            print("That did not work. The agents answer without a language model.", flush=True)
    manifests = [WEB / "package-lock.json", WEB / "package.json"]
    files = [p for folder in (WEB / "src", WEB / "public", ROOT / "config") for p in folder.rglob("*") if p.is_file()]       # config: the plant packs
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
    for name in ("metal_tool_chest", "portable_welding_cart", "hand_truck",
                 "industrial_storage_cart", "korean_fire_extinguisher_01"):
        model = DIST / "models" / "polyhaven" / name / f"{name}.gltf"
        spec = json.loads(model.read_text(encoding="utf8"))
        for entry in spec["buffers"] + spec["images"]:
            if not (model.parent / entry["uri"]).is_file():
                raise RuntimeError(f"Missing model resource for {name}: {entry['uri']}")
    for material in ("hangar_concrete_floor", "blue_metal_plate", "metal_plate"):
        for layer in (["diff"] if material == "hangar_concrete_floor" else []) + ["nor_gl", "rough"]:
            if not (DIST / "textures" / material / (layer + ".jpg")).is_file():
                raise RuntimeError(f"Missing {material} map: {layer}")
    runs = json.loads((WEB / "src/warning/milling.json").read_text(encoding="utf-8-sig"))
    expected = [(case, i) for case, count in ((1, 17), (5, 6)) for i in range(1, count + 1)]
    if ([(r["case"], r["run"]) for r in runs] != expected
            or any(len(r["peaks"]) != 4 or any(len(signal) != 360 for signal in r["peaks"]) for r in runs)
            or [(r["case"], r["run"]) for r in runs if r["wear"] is None] != [(1, i) for i in (2, 3, 5, 16)]):
        raise RuntimeError("Incomplete CNC lab data. Restore frontend/src/warning/milling.json from Git.")
    print("Ready. Checked 200 shifts, three Two Futures incidents, 23 CNC runs and factory assets.")
    print("Held-out results at 65:", data.evaluation(65)["splits"][1]["model"]["counts"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="prepare, verify and exit")
    parser.add_argument("--futures", action="store_true", help="open One Fault, Two Futures first")
    parser.add_argument("--room", action="store_true", help="open the Control room first")
    parser.add_argument("--live", action="store_true", help="the live plant: a simulated controller speaks OPC UA, the agents listen")
    parser.add_argument("--phones", action="store_true", help="let phones in the same network join a shift")
    parser.add_argument("--port", type=int)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        raise RuntimeError("Use 64-bit Python 3.11 or 3.12.")
    if not (ROOT / "roottwin/sim_v1_demo.npz").is_file():
        raise RuntimeError("Incomplete checkout. Restore roottwin/sim_v1_demo.npz from Git.")
    if Path(sys.prefix).resolve() != ENV.resolve():
        prepare(args.live)
        run(PYTHON, ROOT / "demo.py", *sys.argv[1:])
        return
    if args.check:
        check()
        return
    if args.live:
        from roottwin.live import main as serve
        sys.argv = ["roottwin.live", "--simulate", "--port", str(args.port or 8040)]
        sys.argv += (["--network"] if args.phones else []) + ([] if args.no_browser else ["--open"])
        serve()
        return
    from roottwin.futures import main as serve
    sys.argv = ["roottwin.futures", "--port", str(args.port or (8016 if args.futures else 8026))]
    if not args.futures:
        sys.argv.append("--room" if args.room or args.phones else "--warning")
    if args.phones:
        sys.argv.append("--phones")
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
