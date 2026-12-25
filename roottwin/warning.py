"""Blind, one-call-per-shift evaluation on the team's SimPy archive.

Only the archive evaluator reads outcome labels. The on-line scorer accepts a
prefix of four measured channels, in [shift, minute, station, sensor] order.
"""
from __future__ import annotations

from collections import OrderedDict, Counter
from functools import lru_cache
from pathlib import Path
from hashlib import sha256
import secrets
from threading import Lock

from fastapi import APIRouter, HTTPException, Query
import numpy as np

from roottwin.line import Line
from roottwin.futures import run_route

SOURCE = Path(__file__).with_name("sim_v1_demo.npz")
DIGEST = "13ffe14026296faacd359ba4bb89b059a431b058839e65da338b9f024399e355"
CHANNELS = ["vibration", "temperature", "current", "cadence"]
MINUTES, TRAIN, COUNT, WINDOW, BASE = 480, 100, 200, 45, 15
IDS = [f"M{i}" for i in range(1, 7)]
router = APIRouter(prefix="/warning", tags=["Last Warning"])


def features(x):
    """Only past and current samples. The first 15 minutes are reference only."""
    ref = np.maximum(np.median(x[:, :BASE], axis=1, keepdims=True), .01)
    z = x / ref
    sums = np.pad(z.cumsum(1, dtype=np.float64), ((0, 0), (1, 0), (0, 0), (0, 0)))
    avg = (sums[:, 5:] - sums[:, :-5]) / 5
    avg = np.concatenate((z[:, :4], avg), axis=1)
    delta = avg - np.concatenate((avg[:, :10], avg[:, :-10]), axis=1)
    return np.concatenate((avg, delta), axis=-1).astype("float32")


def fit(x, down):
    from sklearn.ensemble import ExtraTreesClassifier
    # Labels are used exclusively in development shifts, up to their first stop.
    f = features(x)
    first = np.where(down.any(2), np.arange(MINUTES), MINUTES).min(1)
    t = np.arange(MINUTES)[None, :]
    use = (t >= BASE) & (t < first[:, None]) & (t % 2 == 1)
    cause = down[np.arange(len(down)), first.clip(max=MINUTES-1)]
    y = ((first[:, None, None] - t[:, :, None] <= WINDOW) & cause[:, None, :])
    model = ExtraTreesClassifier(n_estimators=32, random_state=42, n_jobs=1,
                                 max_depth=9, min_samples_leaf=8, class_weight="balanced")
    return model.fit(f[use].reshape(-1, 8), y[use].ravel())


def scores(model, x):
    f = features(x)
    # Restrict scoring to stations with recent output. Scores are votes, not calibrated probabilities.
    v = model.predict_proba(f.reshape(-1, 8))[:, 1].reshape(f.shape[:3])
    v[(f[..., 3] < .5) | (x[..., 3] <= 0)] = 0
    v[:, :BASE] = 0
    return v * 100


def first_alarm(v, threshold):
    """Three consecutive readings on the same machine. Earliest crossing wins."""
    alarm = np.minimum(np.minimum(v[:, :-2], v[:, 1:-1]), v[:, 2:])
    armed = alarm.max(2) >= threshold
    t = armed.argmax(1)
    m = alarm[np.arange(len(t)), t].argmax(1)
    return [(int(i+3), int(j)) if ok else (None, None) for i, j, ok in zip(t, m, armed.any(1))]


def outcome(label, minute, machine):
    stop, roots = label
    if len(roots) > 1:
        return "multiple"
    if stop is None:
        return "clear" if minute is None else "false"
    if minute is None or minute >= stop:
        return "miss"
    if machine != roots[0]:
        return "wrong"
    if stop - minute > WINDOW:
        return "early"
    return "hit"


def label_of(down):
    minutes = np.flatnonzero(down.any(1))
    if not len(minutes):
        return None, []
    t = int(minutes[0])
    return t + 1, np.flatnonzero(down[t]).tolist()


def report(calls, labels):
    rows, leads = [], []
    for i, ((minute, station), label) in enumerate(zip(calls, labels)):
        stop, roots = label
        result = outcome(label, minute, station)
        if result == "hit":
            leads.append(stop - minute)
        rows.append(dict(id=i, result=result, alert=minute, station=station, stop=stop, roots=roots))
    return dict(rows=rows, counts=dict(Counter(r["result"] for r in rows)),
                median=float(np.median(leads)) if leads else None)


def projection(station):
    """Conditional line response to a stop, separate from archived sensor data."""
    line = Line()
    line.command("LINE", "start_line")
    line.step(25)
    line.command(IDS[station], "stop_machine")
    frames = []
    for t in range(1, 37):
        line.step()
        state = [m.status for m in line.machines]
        frames.append(dict(t=t, state=state, buffers=[len(b) for b in line.buffers]))
        if "working" not in state:
            break
    return frames


def decision(station, code):
    """After reveal only. Compare first visits on one simplified line checkpoint."""
    line = Line()
    spec = line.catalog[code]
    if not spec.stops_machine:
        return None
    skill = "mechanic" if spec.repair.skill == "operator" else spec.repair.skill
    line = Line(workers=(("W1", skill),))
    line.command("LINE", "start_line")
    line.step(25)
    root = IDS[station]
    line.command(root, "inject_fault", {"fault_code": code})
    line.step(spec.ramp_min + 25)
    return dict(skill=skill, root=root, horizon=90,
                routes={mid: run_route(line, mid, root) for mid in IDS})


class Archive:
    def __init__(self, path=SOURCE):
        if sha256(Path(path).read_bytes()).hexdigest() != DIGEST:
            raise ValueError("SimPy demo data damaged. Restore roottwin/sim_v1_demo.npz from Git.")
        with np.load(path, allow_pickle=False) as packed:
            self.x = packed["readings_milli"] / 1000
            down = packed["down"]
            self.codes = packed["first_codes"]
        self.model = fit(self.x[:TRAIN], down[:TRAIN])
        self.labels = [label_of(d) for d in down]
        self.votes = np.concatenate([scores(self.model, batch) for batch in np.array_split(self.x, 10)])
        self.vib = features(self.x)[..., 0]
        self.vib[:, :BASE] = 0

        # Fit a competing one-channel rule on development shifts alone.
        # One vote per correctly warned single stop or quiet no-stop shift.
        def performance(ratio):
            calls = first_alarm(self.vib[:TRAIN], ratio)
            return sum(outcome(l, *c) in ("hit", "clear") for l, c in zip(self.labels[:TRAIN], calls))
        self.ratio = max((i/100 for i in range(100, 201, 2)), key=performance)

    @lru_cache(maxsize=19)
    def evaluation(self, threshold):
        calls = first_alarm(self.votes, threshold)
        baseline = first_alarm(self.vib, self.ratio)
        # Same alarm time, but select the highest instantaneous vibration instead.
        loudest = [(m, int(self.x[i, m-1, :, 0].argmax())) if m else (None, None)
                   for i, (m, _) in enumerate(calls)]
        return dict(threshold=threshold, ratio=self.ratio, splits=[
            dict(model=report(calls[s], self.labels[s]), vibration=report(baseline[s], self.labels[s]),
                 loudest=report(loudest[s], self.labels[s]))
            for s in [slice(TRAIN), slice(TRAIN, None)]])

    def observe(self, i, threshold, limit=MINUTES):
        # Scan in forward order. Neither the cut nor the call depends on a label.
        minute, station = first_alarm(self.votes[i:i+1, :limit], threshold)[0]
        cut = minute or limit
        raw = self.x[i, :cut]
        # Recompute the prediction using only the released prefix.
        v = scores(self.model, raw[None])
        if first_alarm(v, threshold)[0] != (minute, station):
            raise ValueError("Prefix mismatch")
        return dict(id=i, threshold=threshold, cut=cut, station=station, minute=minute,
                    sensors=raw.tolist(), votes=v[0].round(2).tolist(),
                    reference=np.median(raw[:BASE], axis=0).round(3).tolist(),
                    projection=projection(station) if station is not None else [])

    def challenge(self, i, minute, station, channel, threshold):
        # Hold one sensor at its reference on the called station only.
        raw = self.x[i:i+1, :minute, station:station+1].copy()
        raw[..., channel] = np.median(raw[:, :BASE, :, channel])
        v = scores(self.model, raw)[0, :, 0]
        sustained = np.minimum(np.minimum(v[:-2], v[1:-1]), v[2:])
        before = self.votes[i, minute-3:minute, station]
        return dict(channel=channel, before=before.tolist(), after=v[-3:].tolist(),
                    still=bool(sustained[-1] >= threshold))

    def reveal(self, i, minute, station):
        stop, roots = self.labels[i]
        codes = [str(self.codes[i, m]) for m in roots]
        return dict(stop=stop, roots=roots, codes=codes, result=outcome(self.labels[i], minute, station),
                    sensors=self.x[i].tolist(),
                    decision=decision(roots[0], codes[0]) if len(roots) == 1 else None)


_init = Lock()
_archive = None
_records = OrderedDict()
_guard = Lock()


def archive():
    global _archive
    with _init:
        if _archive is None:
            if not SOURCE.is_file():
                raise HTTPException(503, "SimPy archive missing. Restore roottwin/sim_v1_demo.npz from Git.")
            _archive = Archive()
        return _archive


@router.get("/reference/{shift}")
def reference(shift: int):
    if not 0 <= shift < COUNT:
        raise HTTPException(404, "Unknown shift")
    raw = archive().x[shift, :BASE]
    return dict(sensors=raw.tolist(), reference=np.median(raw, axis=0).round(3).tolist())


@router.post("/scan/{shift}")
def scan(shift: int, threshold: int = Query(65, ge=5, le=95)):
    if not 0 <= shift < COUNT:
        raise HTTPException(404, "Unknown shift")
    data = archive().observe(shift, threshold)
    ticket = secrets.token_hex(12)
    with _guard:
        _records[ticket] = (shift, data["minute"], data["station"], threshold)
        while len(_records) > 256:
            _records.popitem(last=False)
    return {**data, "ticket": ticket}


@router.get("/challenge/{ticket}/{channel}")
def challenge(ticket: str, channel: int):
    with _guard:
        record = _records.get(ticket)
    if not record or record[1] is None or not 0 <= channel < len(CHANNELS):
        raise HTTPException(404, "A recorded warning and a valid channel are required.")
    shift, minute, station, threshold = record
    return archive().challenge(shift, minute, station, channel, threshold)


@router.get("/reveal/{ticket}")
def reveal(ticket: str):
    with _guard:
        record = _records.get(ticket)
    if not record:
        raise HTTPException(404, "Run the shift again to record a new forecast.")
    shift, minute, station, threshold = record
    return {**archive().reveal(shift, minute, station), "id": shift, "minute": minute,
            "station": station, "threshold": threshold, "ticket": ticket}


@router.get("/evidence")
def evidence(threshold: int = Query(65, ge=5, le=95)):
    return archive().evaluation(threshold)
