"""Maintainer utility: python -m scripts.pack_warning from the repository root."""
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

from roottwin.warning import CHANNELS, COUNT, IDS, MINUTES

ORIGINAL = Path("data/processed/sim_v1.parquet")
OUTPUT = Path("roottwin/sim_v1_demo.npz")


def main():
    if sha256(ORIGINAL.read_bytes()).hexdigest() != "0f0fb064c89c76f7997cc7a34376c368cd99d3d837e05902764c84a889b97549":
        raise ValueError("Expected the reviewed SimPy v1 simulation file")
    keys = ["scenario_id", "t_min", "machine_id"]
    frame = pd.read_parquet(ORIGINAL, columns=keys + CHANNELS + ["state", "fault_code"])
    frame = frame.set_index(keys).sort_index()
    expected = pd.MultiIndex.from_product([
        [f"GEN-42-{i:04d}" for i in range(COUNT)], range(1, MINUTES + 1), IDS
    ])
    if frame.index.tolist() != expected.tolist():
        raise ValueError("Expected every station once per minute per shift")
    shape = (COUNT, MINUTES, len(IDS))
    x = frame[CHANNELS].to_numpy(dtype=float).reshape(*shape, len(CHANNELS))
    scaled = np.rint(x * 1000).astype("<i4")
    np.testing.assert_array_equal(scaled / 1000, x)
    down = (frame.state == "down").to_numpy().reshape(shape)
    # Store only first-stop codes. No model predictions or other source columns.
    stops = down.any(axis=2)
    first = stops.argmax(axis=1)
    codes = np.full((COUNT, len(IDS)), "", dtype="<U32")
    raw = frame.fault_code.to_numpy().reshape(shape)
    for i in np.flatnonzero(stops.any(axis=1)):
        for j in np.flatnonzero(down[i, first[i]]):
            code = raw[i, first[i], j]
            if not isinstance(code, str) or not code or len(code)>32:
                raise ValueError("Invalid first-stop code")
            codes[i, j] = code
    np.savez_compressed(OUTPUT, readings_milli=scaled, down=down, first_codes=codes)
    print(OUTPUT, OUTPUT.stat().st_size, sha256(OUTPUT.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
