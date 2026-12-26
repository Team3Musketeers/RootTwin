// CAD export -> one small .glb the twin can load (public/models/manifest.json, "assembled": true).
//   node scripts/cad_to_glb.mjs <export dir> frontend/public/models/press.glb
// The export dir holds one binary STL per body plus bodies.json: [{ file, twinId, finish, color }], millimetres, Z up,
// front towards -Y, every body at its place in the machine. Written: metres, Y up, one node per twin part id with one
// mesh per finish, smooth normals with sharp edges kept, 16-bit positions, meshopt compression (decoder already in the app).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Buffers, load, reorder, shade, simplify, solid, writeGlb } from "./mesh_tools.mjs";

const [dir, out] = process.argv.slice(2);
if (!dir || !out) { console.error("usage: node scripts/cad_to_glb.mjs <export dir> <out.glb>"); process.exit(1); }
const { Color } = await load("three");
// how each finish of the CAD model looks: roughness, metalness, relief of the surface, floor grime, glow
const PAINT = [0.42, 0.1, 0.3, 1], STEEL = [0.32, 0.85, 0.08], ZINC = [0.4, 0.75, 0], BLACK = [0.5, 0.05, 0.2], BRASS = [0.34, 0.9, 0.05];
const LOOK = {
  paint: PAINT, cowl: PAINT, motor: PAINT, stands: PAINT, pump: PAINT, bell: PAINT, panel: PAINT, base: [0.55, 0.15, 0.6, 1], guard: PAINT, letters: [0.38, 0.6, 0],
  bolts: ZINC, nuts: ZINC, eyes: ZINC, clamps: ZINC, valves: ZINC, clamp: ZINC,
  black: BLACK, plug: BLACK, fan: BLACK, frame: BLACK, optics: [0.12, 0.1, 0], breather: BRASS, bronze: BRASS, cage: BRASS, brg_cage: BRASS,
  glass: [0.08, 0, 0, 0, 0.35], screen: [0.12, 0, 0, 0, 0.8], buttons: [0.35, 0, 0, 0, 0.5], estop: [0.3, 0, 0], estop_base: [0.4, 0, 0], spider: [0.7, 0, 0.2],
};
const WHOLE = { "PRS.seal": [0.8, 0, 0.3], "PRS.dieSprings": [0.4, 0.15, 0], "PRS.rod": [0.12, 1, 0] };          // bodies without a finish name
const lookOf = (b) => LOOK[b.finish] ?? WHOLE[b.twinId] ?? STEEL;

/** Binary STL -> welded, indexed triangles in metres, Y up. */
function readStl(file) {
  const b = readFileSync(join(dir, file)), n = b.readUInt32LE(80), pos = [], idx = new Uint32Array(n * 3), seen = new Map();
  for (let t = 0, o = 84; t < n; t++, o += 50) for (let c = 0; c < 3; c++) {
    const p = o + 12 + c * 12, x = b.readFloatLE(p), y = b.readFloatLE(p + 4), z = b.readFloatLE(p + 8), k = `${Math.round(x * 500)},${Math.round(y * 500)},${Math.round(z * 500)}`;
    let i = seen.get(k);
    if (i === undefined) { i = pos.length / 3; seen.set(k, i); pos.push(x / 1000, z / 1000, -y / 1000); }
    idx[t * 3 + c] = i;
  }
  return { pos: new Float32Array(pos), idx };
}
/** Error nobody can see: 0.08 mm on a roller, up to 0.5 mm on an upright. */
function tolerance(pos) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  return Math.min(0.0005, Math.max(0.00008, (Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2) * 0.0012));
}

// ------------------------------------------------------------------ glTF
const gltf = {
  asset: { version: "2.0", generator: "RootTwin scripts/cad_to_glb.mjs" }, extensionsUsed: ["EXT_meshopt_compression", "KHR_mesh_quantization"], extensionsRequired: ["EXT_meshopt_compression", "KHR_mesh_quantization"],
  scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [],
};
const buffers = new Buffers(true);
const materials = new Map();
function material(b) {
  const [rough, metal, relief = 0, grime = 0, glow = 0] = lookOf(b), key = [b.color, rough, metal, relief, grime, glow].join();
  if (!materials.has(key)) {
    const c = new Color(b.color);
    materials.set(key, gltf.materials.length);
    gltf.materials.push({ name: b.finish || b.twinId.split(".")[1], pbrMetallicRoughness: { baseColorFactor: [c.r, c.g, c.b, 1].map((x) => +x.toFixed(5)), roughnessFactor: rough, metallicFactor: metal },
      extras: { relief, ...(grime ? { grime: true } : {}), ...(glow ? { glow } : {}) } });
  }
  return materials.get(key);
}
const { bodies } = JSON.parse(readFileSync(join(dir, "bodies.json"), "utf8")), parts = new Map();
let before = 0, after = 0;
for (const b of bodies) {
  const raw = readStl(b.file), m = shade(raw.pos, solid(raw.pos, simplify(raw.pos, raw.idx, tolerance(raw.pos))));
  const vertex = (i, a) => raw.pos[m.from[i] * 3 + a];
  before += raw.idx.length / 3; after += m.idx.length / 3;
  const [remap, unique] = reorder(m.idx), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.from.length; i++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], vertex(i, a)); hi[a] = Math.max(hi[a], vertex(i, a)); }
  const scale = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 32767, pos = new Uint8Array(unique * 8), nor = new Int8Array(unique * 4), pv = new DataView(pos.buffer), max = [0, 0, 0];
  for (let i = 0; i < remap.length; i++) {
    const j = remap[i];
    if (j === 0xffffffff) continue;
    for (let a = 0; a < 3; a++) {
      const q = Math.round((vertex(i, a) - lo[a]) / scale);
      pv.setInt16(j * 8 + a * 2, q, true); max[a] = Math.max(max[a], q); nor[j * 4 + a] = m.nor[i * 3 + a];
    }
  }
  const at = gltf.accessors.length;
  gltf.accessors.push(
    { bufferView: buffers.view(pos, unique, 8, "ATTRIBUTES", 34962), componentType: 5122, count: unique, type: "VEC3", min: [0, 0, 0], max },
    { bufferView: buffers.view(new Uint8Array(nor.buffer), unique, 4, "ATTRIBUTES", 34962), componentType: 5120, normalized: true, count: unique, type: "VEC3" },
    buffers.indices(m.idx, unique));
  gltf.meshes.push({ primitives: [{ attributes: { POSITION: at, NORMAL: at + 1 }, indices: at + 2, material: material(b) }] });
  gltf.nodes.push({ mesh: gltf.meshes.length - 1, translation: lo, scale: [scale, scale, scale] });
  if (!parts.has(b.twinId)) parts.set(b.twinId, []);
  parts.get(b.twinId).push(gltf.nodes.length - 1);
}
for (const [name, children] of parts) { gltf.nodes.push({ name, children }); gltf.scenes[0].nodes.push(gltf.nodes.length - 1); }
const bytes = writeGlb(out, gltf, buffers);
console.log(`${out}: ${parts.size} parts, ${bodies.length} bodies, ${before} -> ${after} triangles, ${gltf.materials.length} finishes, ${(bytes / 1024).toFixed(0)} KB`);
