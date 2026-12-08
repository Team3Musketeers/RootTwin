"""Bake ambient occlusion onto the hall floor (headless Blender, Cycles).

    blender -b -P scripts/bake_ao.py -- scene.glb frontend/public/textures/bake/floor_ao.jpg [--samples 256] [--distance 1.5] [--cpu]

scene.glb comes from the 3D twin in dev mode: open the factory overview and run `__exportStatic()` in the browser
console. It holds a `floor` mesh (the hall floor with its UVs) and an `occluders` mesh (machines, racks, walls,
columns, fences, props). The result is a 2048 x 1024 grayscale JPG (white = open, dark = occluded) that Hall.tsx uses
as the floor's aoMap. Keep scene.glb and any .blend out of git.
"""
import argparse
import os
import sys
import time

import bpy
import numpy as np

W, H = 2048, 1024


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="bake_ao.py")
    p.add_argument("glb")
    p.add_argument("out")
    p.add_argument("--samples", type=int, default=256)
    p.add_argument("--distance", type=float, default=1.5, help="AO ray length in metres")
    p.add_argument("--cpu", action="store_true", help="do not try CUDA / OptiX")
    return p.parse_args(argv)


def use_gpu(scene):
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except KeyError:
        return "CPU"
    for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
        except TypeError:
            continue
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            return f"{kind}: {', '.join(d.name for d in gpus)}"
    return "CPU"


def blur(a, r=2):
    """Separable box blur (edge-clamped), run twice ~ gaussian. Cleans the remaining sample noise; AO is low-frequency."""
    for _ in range(2):
        for axis in (0, 1):
            pad = [(0, 0), (0, 0)]
            pad[axis] = (r, r)
            p = np.pad(a, pad, mode="edge")
            c = np.cumsum(p, axis=axis, dtype=np.float64)
            c = np.concatenate([np.zeros_like(np.take(c, [0], axis=axis)), c], axis=axis)
            n = a.shape[axis]
            a = (np.take(c, np.arange(2 * r + 1, n + 2 * r + 1), axis=axis) - np.take(c, np.arange(0, n), axis=axis)) / (2 * r + 1)
    return a.astype(np.float32)


def main():
    a = args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.glb))
    floor = next((o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("floor")), None)
    if floor is None:
        sys.exit("bake_ao: no 'floor' mesh in " + a.glb)
    print(f"bake_ao: {len(bpy.data.objects)} objects, floor '{floor.name}' with {len(floor.data.vertices)} vertices")

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    print("bake_ao: device", "CPU" if a.cpu else use_gpu(scene))
    scene.cycles.samples = a.samples
    scene.cycles.use_denoising = False                      # bakes are not denoised by Cycles; see blur() below
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.light_settings.distance = a.distance       # AO bake ray length

    img = bpy.data.images.new("floor_ao", W, H, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    mat = bpy.data.materials.new("floor_bake")
    try:
        mat.use_nodes = True                                  # always on (and deprecated) in Blender 5
    except AttributeError:
        pass
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = img
    mat.node_tree.nodes.active = node
    floor.data.materials.clear()
    floor.data.materials.append(mat)

    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    floor.select_set(True)
    bpy.context.view_layer.objects.active = floor
    t = time.time()
    bpy.ops.object.bake(type="AO", margin=8, use_clear=True)
    print(f"bake_ao: baked {W}x{H} at {a.samples} samples in {time.time() - t:.0f} s")

    px = np.empty(W * H * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    ao = blur(px[0::4].reshape(H, W))
    ao = np.clip(ao, 0, 1)
    print(f"bake_ao: AO mean {ao.mean():.3f}, min {ao.min():.3f}, {(ao < 0.9).mean() * 100:.1f} % of texels occluded")

    out = bpy.data.images.new("floor_ao_out", W, H, alpha=False)   # 8-bit, written as-is (data, no view transform)
    out.colorspace_settings.name = "Non-Color"
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = ao
    out.pixels.foreach_set(rgba.ravel())
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    s = scene.render.image_settings
    s.file_format = "JPEG"
    s.color_mode = "BW"
    s.quality = 90
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    out.save_render(os.path.abspath(a.out), scene=scene)

    check = bpy.data.images.load(os.path.abspath(a.out))     # the saved bytes must be the AO values (no sRGB curve)
    check.colorspace_settings.name = "Non-Color"
    cp = np.empty(check.size[0] * check.size[1] * check.channels, dtype=np.float32)
    check.pixels.foreach_get(cp)
    print(f"bake_ao: wrote {a.out} ({os.path.getsize(a.out) / 1e3:.0f} kB), mean read back {cp[0::check.channels].mean():.3f}")


main()
