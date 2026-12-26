"""Checks the bearing formula of the component lab against measured, really damaged bearings, and writes the picture for it.

    python scripts/bearing_spectrum.py        # needs data/raw/cwru (scripts/download_datasets.py)

Data: Case Western Reserve University Bearing Data Center, drive-end accelerometer, 12 kHz, no load. Bearing SKF 6205-2RS JEM
with a 0.18 mm (0.007 in) spark-eroded pit. The spectrum of the envelope shows how often per second a ball hits the pit;
frontend/src/ops/library.ts works out the same number from the size of the bearing and the speed of the shaft alone.
Writes frontend/src/ops/measured.json (spectra from 5 to 400 Hz, highest point = 1).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import scipy.io
from scipy.signal import butter, hilbert, sosfiltfilt

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from roottwin.datasets import RAW  # noqa: E402

FS, BALLS, BALL, PITCH = 12_000, 9, 7.94, (25 + 52) / 2        # 6205 as in library.ts: ISO 15 size, makers' ball set
CASES = {"outer": ("OR007_6_0.mat", 1), "inner": ("IR007_0.mat", -1)}


def envelope_spectrum(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    band = sosfiltfilt(butter(4, [2000, 4500], "bandpass", fs=FS, output="sos"), x)       # the housing rings in this band at every hit
    env = np.abs(hilbert(band))
    n = 2 ** 15                                                                          # 0.37 Hz per line
    pieces = [env[i:i + n] for i in range(0, len(env) - n, n // 2)]
    spec = np.mean([np.abs(np.fft.rfft((p - p.mean()) * np.hanning(n))) for p in pieces], axis=0)
    return np.fft.rfftfreq(n, 1 / FS), spec


out = {}
for name, (file, sign) in CASES.items():
    m = scipy.io.loadmat(RAW / "cwru" / file)
    x = m[next(k for k in m if k.endswith("_DE_time"))].ravel()
    rpm = float(m[next(k for k in m if k.endswith("RPM"))].item())
    f, s = envelope_spectrum(x)
    tone = BALLS / 2 * rpm / 60 * (1 - sign * BALL / PITCH)
    near = (f > tone * 0.95) & (f < tone * 1.05)
    peak = float(f[near][s[near].argmax()])
    keep = (f >= 5) & (f <= 400)
    line = s[keep].reshape(-1)
    lines = line[: len(line) // 2 * 2].reshape(-1, 2).max(1)                              # every second line: the peak stays
    freq = f[keep][: len(line) // 2 * 2].reshape(-1, 2).mean(1)
    top = float(f[(f > 40) & (f < 400)][s[(f > 40) & (f < 400)].argmax()])
    out[name] = dict(rpm=rpm, formula=round(tone, 2), measured=round(peak, 2), from_hz=round(float(freq[0]), 3), step_hz=round(float(freq[1] - freq[0]), 4), spectrum=[round(float(v), 3) for v in lines / lines.max()])
    print(f"{name}: {rpm:.0f} rpm, formula {tone:.2f} Hz, measured peak {peak:.2f} Hz ({100 * (peak / tone - 1):+.2f} %), highest line of all {top:.2f} Hz")
path = ROOT / "frontend" / "src" / "ops" / "measured.json"
path.write_text(json.dumps(dict(source="Case Western Reserve University Bearing Data Center, 6205 bearing with a 0.18 mm pit, 12 kHz, no load", **out), separators=(",", ":")) + "\n", encoding="utf-8")
print(path, path.stat().st_size, "bytes")
