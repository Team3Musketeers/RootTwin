"""Build the optional CNC lab data from NASA's mill.zip. See docs/FACTORY.md."""
import hashlib
import io
import json
from pathlib import Path
import sys
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat

DEST = Path(__file__).resolve().parents[1] / "frontend" / "src" / "warning" / "milling.json"
FIELDS = ["smcAC", "vib_spindle", "AE_spindle", "vib_table"]


def extract(path):
    with ZipFile(path) as archive:
        data = archive.read("mill.mat")
    if hashlib.sha256(data).hexdigest() != "71486a857939d1416c86c7cf0c469d5e69c7c30495e01ec8a0e13aafd2a313cb":
        raise ValueError("Unexpected mill.mat release")
    # Two complete cases with the same feed and depth, different workpiece materials.
    records = []
    for row in loadmat(io.BytesIO(data), squeeze_me=True)["mill"]:
        case = int(row["case"])
        if case not in (1, 5):
            continue
        series = np.stack([row[field] for field in FIELDS])
        if series.shape != (4, 9000) or not np.isfinite(series).all():
            raise ValueError("Unexpected channel layout")
        peaks = np.abs(series.reshape(4, 360, 25)).max(axis=-1)
        records.append(dict(case=case, run=int(row["run"]), feed=float(row["feed"]),
                            depth=float(row["DOC"]), material=int(row["material"]),
                            wear=None if np.isnan(row["VB"]) else float(row["VB"]),
                            peaks=peaks.round(5).tolist()))
    return sorted(records, key=lambda x: (x["case"], x["run"]))


if __name__ == "__main__":
    rows = extract(sys.argv[1])
    DEST.write_text(json.dumps(rows, separators=(",", ":"), allow_nan=False)+"\n", encoding="utf8")
    print(len(rows), "runs,", sum(r["wear"] is not None for r in rows), "wear measurements")
    print([(r['case'],r['run'],r['wear'],max(r['peaks'][0])) for r in rows if r['case']==5])
