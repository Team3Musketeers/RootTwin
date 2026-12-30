"""One Fault, Two Futures. Isolated simulation, no broker, commands or database in production.

python -m roottwin.futures --export   # regenerate the offline cases
python -m roottwin.futures            # serve the built UI and run the simulation locally
"""
from __future__ import annotations

import argparse
import json
from copy import deepcopy
from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles

from roottwin.components import component_for
from roottwin.diagnosis.graph import diagnose, line_graph
from roottwin.diagnosis.symptoms import abnormal, symptoms
from roottwin.line import Line, NOMINAL

FRONTEND = Path(__file__).resolve().parents[1] / "frontend"
CASES = {"A": ("M3", 7), "B": ("M2", 19), "C": ("M4", 31)}
HORIZON = 90
FAULT = "BEARING_WEAR"
router = APIRouter()


def run_route(incident: Line, first: str, root: str) -> dict:
    """Fork the entire checkpoint including buffers, jobs, counters and RNG state."""
    line = deepcopy(incident)
    worker = line.workers[0]
    route = [first] if first == root else [first, root]
    destination = iter(route)
    start = line.kpis()
    parts = [0]
    phases = []
    for minute in range(HORIZON):
        if worker.task is None:
            target = next(destination, None)
            if target:
                error = line.command(target, "dispatch_worker", {"worker_id": worker.id})
                if error:
                    raise RuntimeError(error)
        task = worker.task
        if task:
            phase = task["kind"] if task["phase"] == "work" else task["phase"]
            # The engine spends a transition tick even on inspections without a lockout.
            if phase == "loto" and task["kind"] == "inspect":
                phase = "setup"
            station = line.machines[task["machine"]].id
        else:
            phase, station = "restart" if not parts[-1] else "running", root
        if not phases or phases[-1]["phase"] != phase or phases[-1]["station"] != station:
            phases.append({"at": minute, "phase": phase, "station": station})
        line.step()
        parts.append(line.kpi["parts_ok"] - start["parts_ok"])
    if not parts[-1] or any(m.faults for m in line.machines):
        raise RuntimeError("The route did not recover within the comparison window")
    return {"route": route, "phases": phases, "parts": parts,
            "down": int(line.kpi["line_down_min"] - start["line_down_min"]),
            "firstGood": next(i for i, count in enumerate(parts) if count)}


def infer(readings: dict) -> dict:
    """Use only measured signals, never the injected station or machine status."""
    sym = {mid: symptoms(values) for mid, values in readings.items()}
    alarms = {mid for mid, flags in sym.items() if abnormal(flags) or flags["idle"]}
    result = diagnose(line_graph(list(readings)), alarms, sym).to_dict()
    result["path"].sort()  # The graph traverses sets, canonicalize the replay across processes.
    return result


def simulate(case: str) -> dict:
    injected, seed = CASES[case]
    line = Line(seed=seed, workers=(("W1", "mechanic"),))
    line.command("LINE", "start_line")
    line.step(25)
    line.command(injected, "inject_fault", {"fault_code": FAULT})
    line.step(line.catalog[FAULT].ramp_min + 25)
    readings = {m.id: line.sensors(i) for i, m in enumerate(line.machines)}
    diagnosis = infer(readings)
    root = diagnosis["root"]
    if root != injected or len(diagnosis["explained"]) != len(readings) - 1:
        raise RuntimeError("Unexpected diagnosis for this demonstration case")
    return {"case": case, "seed": seed, "horizon": HORIZON, "minute": int(line.t),
            "nominal": NOMINAL, "readings": readings, "diagnosis": diagnosis,
            "status": {m.id: m.status for m in line.machines},
            "buffers": [len(buf) for buf in line.buffers], "capacity": line.buffer_cap,
            "fault": FAULT, "component": component_for(injected, FAULT),
            "routes": {mid: run_route(line, mid, root) for mid in readings}}


@router.get("/futures/{case}")
def incident(case: str) -> dict:
    if case not in CASES:
        raise HTTPException(404, "Unknown incident")
    return simulate(case)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--export", action="store_true")
    parser.add_argument("--open", action="store_true", help="open the demo once the server is listening")
    parser.add_argument("--port", type=int, default=8016)
    parser.add_argument("--warning", action="store_true", help="warm up and open The Last Warning")
    parser.add_argument("--room", action="store_true", help="open the Control room")
    parser.add_argument("--phones", action="store_true", help="let phones in the same network join a shift: the server then listens to the network, not only to this computer")
    args = parser.parse_args()
    if args.export:
        cases = {key: simulate(key) for key in CASES}
        path = FRONTEND / "src" / "futures" / "replay.json"
        path.write_text(json.dumps(cases, separators=(",", ":")) + "\n", encoding="utf-8")
        return
    import os
    import uvicorn
    host = os.environ["ROOTTWIN_HOST"] = "0.0.0.0" if args.phones else "127.0.0.1"
    app = FastAPI()
    from roottwin.rooms import address, router as rooms_router
    from roottwin.voice import router as voice_router
    from roottwin.warning import archive, router as warning_router
    app.include_router(router)
    app.include_router(warning_router)
    app.include_router(rooms_router)
    app.include_router(voice_router)
    page = "ops" if args.room else "warning" if args.warning else "demo"
    if args.warning:
        print("Preparing The Last Warning from the local SimPy archive...", flush=True)
        archive()
    app.mount("/", StaticFiles(directory=FRONTEND / "dist", html=True))
    print(f"RootTwin   http://127.0.0.1:{args.port}/?{page}")
    if args.phones:
        print(f"For phones in the same network: http://{address()}:{args.port}/?ops   (stop with Ctrl+C when you are done)")
    server = uvicorn.Server(uvicorn.Config(app, host=host, port=args.port))
    if args.open:
        import threading
        import time
        import webbrowser

        def launch():
            while not server.started:
                time.sleep(0.1)
            webbrowser.open(f"http://127.0.0.1:{args.port}/?{page}")

        threading.Thread(target=launch, daemon=True).start()
    server.run()


if __name__ == "__main__":
    main()
