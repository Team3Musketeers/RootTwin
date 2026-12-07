"""Download CC0 assets from Poly Haven (polyhaven.com, public domain) for the 3D twin.

    python scripts/fetch_polyhaven.py            # props + pipes (glTF 1k) and PBR texture sets (1k jpg)
    python scripts/fetch_polyhaven.py --optimize # same, then each prop gets ~half the triangles and 512 px textures
                                                 # (4x less GPU memory; needs Node: runs npx @gltf-transform/cli@4)

Models go to frontend/public/models/polyhaven/<id>/<id>.gltf (+ .bin + textures), textures to
frontend/public/textures/<id>/{diff,nor_gl,rough,metal}.jpg. Already downloaded files are skipped.
Machines are NOT downloaded: no CC0 CNC / robot / conveyor exists there, and the machines must stay
part-by-part CAD for the exploded view (see frontend/src/twin/machines/).
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "frontend" / "public"
API = "https://api.polyhaven.com"
UA = {"User-Agent": "roottwin-asset-fetch"}

MODELS = ["metal_tool_chest", "tool_cart", "portable_welding_cart", "hand_truck", "cardboard_box_01", "Barrel_01",
          "korean_fire_extinguisher_01", "plastic_crate_03", "power_box_01", "worn_metal_rack", "industrial_storage_cart",
          "modular_industrial_pipes_01"]
TEXTURES = {"hangar_concrete_floor": ["diff", "nor_gl", "rough"], "blue_metal_plate": ["diff", "nor_gl", "rough", "metal"],
            "painted_metal_shutter": ["diff", "nor_gl", "rough"], "corrugated_iron": ["diff", "nor_gl", "rough"],
            "metal_plate": ["diff", "nor_gl", "rough", "metal"]}


def get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def save(url: str, dest: Path) -> int:
    if dest.exists():
        return 0
    dest.parent.mkdir(parents=True, exist_ok=True)
    data = get(url)
    dest.write_bytes(data)
    return len(data)


def optimize(mid: str, d: Path) -> None:
    """Props are small on screen: weld + simplify (35 %, 0.08 % max error) and 512 px textures, with glTF-Transform."""
    npx = shutil.which("npx")
    if not npx:
        print("  (npx not found: install Node.js to optimize)", flush=True)
        return
    cli = [npx, "--yes", "@gltf-transform/cli@4"]
    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        for step in (["weld", d / f"{mid}.gltf", t / "a.glb"],
                     ["simplify", t / "a.glb", t / "b.glb", "--ratio", "0.35", "--error", "0.0008"],
                     ["resize", t / "b.glb", t / "c.glb", "--width", "512", "--height", "512"],
                     ["copy", t / "c.glb", t / "out" / f"{mid}.gltf"]):
            subprocess.run([*cli, *map(str, step)], check=True, capture_output=True)
        shutil.rmtree(d)
        shutil.copytree(t / "out", d)
    (d / ".optimized").write_text("weld + simplify 0.35 + 512 px textures (scripts/fetch_polyhaven.py --optimize)\n")


def main():
    total, opt = 0, "--optimize" in sys.argv
    for mid in MODELS:
        d = ROOT / "models" / "polyhaven" / mid
        if (d / ".optimized").exists():                      # already fetched and optimized
            continue
        g = json.loads(get(f"{API}/files/{mid}"))["gltf"]["1k"]["gltf"]
        total += save(g["url"], d / f"{mid}.gltf")
        for rel, f in g.get("include", {}).items():
            if ".." in Path(rel).parts:                     # never write outside the asset folder
                raise ValueError(f"{mid}: unsafe path {rel}")
            total += save(f["url"], d / rel)
        if opt:
            optimize(mid, d)
        print("model  ", mid, "(optimized)" if opt else "", flush=True)
    for tid, maps in TEXTURES.items():
        files = json.loads(get(f"{API}/files/{tid}"))
        for m in maps:
            key = {"diff": "Diffuse", "nor_gl": "nor_gl", "rough": "Rough", "metal": "Metal"}[m]
            if key in files:
                total += save(files[key]["1k"]["jpg"]["url"], ROOT / "textures" / tid / f"{m}.jpg")
        print("texture", tid, flush=True)
    (ROOT / "models" / "polyhaven" / "LICENSE.txt").write_text(
        "All assets in this folder and in ../../textures/ are from Poly Haven (https://polyhaven.com), "
        "licensed CC0 1.0 (public domain).\n", encoding="utf-8")
    print(f"downloaded {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
