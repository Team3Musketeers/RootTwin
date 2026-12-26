// Lighter copy of a downloaded model, same names, materials, pictures and node tree:
//   node scripts/slim_model.mjs <in.glb|in.gltf> <out.glb|out.gltf> --longest 2.6 --error 0.6
// --longest or --height: the model's longest side or its height once placed in the hall (m); --error: how far a surface
// may move there at most (mm), less on big panels and on very small parts.
// Plain-coloured meshes are welded, simplified and shaded again (edges sharper than --crease stay sharp); meshes with texture
// coordinates only lose triangles, their vertices keep the normals the pictures were made for. Output .glb = meshopt
// compressed; .gltf = plain .bin next to it (pictures stay where they are).
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Buffers, load, MeshoptDecoder, reorder, shade, simplify, solid, writeGlb } from "./mesh_tools.mjs";

const args = process.argv.slice(2), opt = (name, or) => { const i = args.indexOf("--" + name); return i < 0 ? or : +args.splice(i, 2)[1]; };
const longest = opt("longest", 1), height = opt("height", 0), error = opt("error", 0.6) / 1000, crease = opt("crease", 35), [input, output] = args;
if (!input || !output) { console.error("usage: node scripts/slim_model.mjs <in> <out> [--longest m | --height m] [--error mm] [--crease degrees]"); process.exit(1); }
const { Matrix4, Object3D, Quaternion, Vector3, Box3 } = await load("three");

// ------------------------------------------------------------------ read
const file = readFileSync(input), binary = file.readUInt32LE(0) === 0x46546c67, jsonLength = binary ? file.readUInt32LE(12) : 0;
const gltf = JSON.parse((binary ? file.subarray(20, 20 + jsonLength) : file).toString());
const sources = gltf.buffers.map((b, i) => (b.uri ? readFileSync(join(dirname(input), decodeURIComponent(b.uri))) : i === 0 && binary ? file.subarray(28 + jsonLength) : null));
const decoded = new Map();
function viewBytes(i) {
  if (!decoded.has(i)) {
    const v = gltf.bufferViews[i], e = v.extensions?.EXT_meshopt_compression;
    let bytes;
    if (e) {
      bytes = new Uint8Array(e.count * e.byteStride);
      MeshoptDecoder.decodeGltfBuffer(bytes, e.count, e.byteStride, sources[e.buffer].subarray(e.byteOffset ?? 0, (e.byteOffset ?? 0) + e.byteLength), e.mode, e.filter);
    } else bytes = Uint8Array.from(sources[v.buffer].subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
    decoded.set(i, bytes);
  }
  return decoded.get(i);
}
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, TYPES = { 5120: ["getInt8", 1], 5121: ["getUint8", 1], 5122: ["getInt16", 2], 5123: ["getUint16", 2], 5125: ["getUint32", 4], 5126: ["getFloat32", 4] };
/** An accessor as raw elements (bytes kept as they are) and as numbers. */
function read(i) {
  const a = gltf.accessors[i], n = WIDTH[a.type], [get, w] = TYPES[a.componentType], bytes = viewBytes(a.bufferView), stride = gltf.bufferViews[a.bufferView].byteStride ?? n * w;
  const dv = new DataView(bytes.buffer, bytes.byteOffset), values = new Float32Array(a.count * n), raw = new Uint8Array(a.count * n * w), at = a.byteOffset ?? 0;
  for (let e = 0; e < a.count; e++) {
    for (let c = 0; c < n; c++) values[e * n + c] = dv[get](at + e * stride + c * w, true);
    raw.set(bytes.subarray(at + e * stride, at + e * stride + n * w), e * n * w);
  }
  return { a, values, raw, size: n * w };
}

// ------------------------------------------------------------------ how big each mesh is in the hall
const scaleOf = new Map(), box = new Box3(), RANGE = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const unit = (a) => (a.normalized ? 1 / RANGE[a.componentType] : 1);               // stored number -> node units
(function walk(ids, up) {
  for (const id of ids) {
    const n = gltf.nodes[id], m = n.matrix ? new Matrix4().fromArray(n.matrix)
      : new Matrix4().compose(new Vector3(...(n.translation ?? [0, 0, 0])), new Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new Vector3(...(n.scale ?? [1, 1, 1])));
    m.premultiply(up);
    if (n.mesh !== undefined) for (const p of gltf.meshes[n.mesh].primitives) {
      const a = gltf.accessors[p.attributes.POSITION], u = unit(a);
      box.union(new Box3(new Vector3(...a.min).multiplyScalar(u), new Vector3(...a.max).multiplyScalar(u)).applyMatrix4(m));
      scaleOf.set(p, Math.max(scaleOf.get(p) ?? 0, m.getMaxScaleOnAxis() * u));
    }
    walk(n.children ?? [], m);
  }
})(gltf.scenes[gltf.scene ?? 0].nodes, new Object3D().matrix);
const extent = box.getSize(new Vector3()), metres = height ? height / extent.y : longest / Math.max(...extent.toArray());          // model units -> hall metres

// ------------------------------------------------------------------ simplify
const buffers = new Buffers(/\.glb$/.test(output)), accessors = [], done = new Map();
let before = 0, after = 0;
function slim(p) {
  const key = JSON.stringify([p.attributes, p.indices]);
  if (done.has(key)) return done.get(key);
  const attributes = Object.fromEntries(Object.entries(p.attributes).map(([name, i]) => [name, read(i)])), pos = attributes.POSITION, count = pos.a.count;
  const source = p.indices === undefined ? Float32Array.from({ length: count }, (_, i) => i) : read(p.indices).values, textured = "TEXCOORD_0" in attributes;
  // one vertex per place (plain colour) or per place, normal and picture position (textured)
  const seen = new Map(), first = [], idx = new Uint32Array(source.length), names = textured ? Object.keys(attributes) : ["POSITION"];
  for (let i = 0; i < source.length; i++) {
    const v = source[i], k = names.map((n) => Buffer.from(attributes[n].raw.buffer, v * attributes[n].size, attributes[n].size).toString("latin1")).join();
    let j = seen.get(k);
    if (j === undefined) { j = first.length; seen.set(k, j); first.push(v); }
    idx[i] = j;
  }
  const P = new Float32Array(first.length * 3);
  first.forEach((v, i) => P.set(pos.values.subarray(v * 3, v * 3 + 3), i * 3));
  const local = scaleOf.get(p) * metres, span = Math.max(...pos.a.max.map((x, c) => x - pos.a.min[c])) * local;       // size of this mesh in the hall
  const allowed = Math.min(error * Math.min(1, Math.max(0.25, 0.4 / span)), span * 0.02);          // finer on big panels (their rounded corners show), and a knob stays a knob
  const kept = solid(P, simplify(P, idx, allowed / local), 1e-11 / local ** 2);
  const m = textured ? { from: null, idx: kept } : shade(P, kept, crease);
  before += source.length / 3; after += m.idx.length / 3;
  const [remap, unique] = reorder(m.idx), out = {};
  const put = (name, element, a, get) => {
    const stride = Math.ceil(element / 4) * 4, data = new Uint8Array(unique * stride);
    for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) data.set(get(i), remap[i] * stride);
    out[name] = accessors.push({ ...a, byteOffset: undefined, count: unique, bufferView: buffers.view(data, unique, stride, "ATTRIBUTES", 34962) }) - 1;
  };
  const vertex = (i) => first[m.from ? m.from[i] : i], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let c = 0; c < 3; c++) { const x = pos.values[vertex(i) * 3 + c]; lo[c] = Math.min(lo[c], x); hi[c] = Math.max(hi[c], x); }
  for (const [name, x] of Object.entries(attributes)) {
    if (name === "NORMAL" && m.nor) put(name, 3, { componentType: 5120, normalized: true, type: "VEC3" }, (i) => new Uint8Array(m.nor.buffer, i * 3, 3));
    else put(name, x.size, { ...x.a, ...(name === "POSITION" ? { min: lo, max: hi } : {}) }, (i) => x.raw.subarray(vertex(i) * x.size, (vertex(i) + 1) * x.size));
  }
  const result = { attributes: out, indices: accessors.push(buffers.indices(m.idx, unique)) - 1 };
  done.set(key, result);
  return result;
}
for (const mesh of gltf.meshes) for (const p of mesh.primitives) if (scaleOf.has(p)) Object.assign(p, slim(p));

// ------------------------------------------------------------------ write
for (const image of gltf.images ?? []) if (image.bufferView !== undefined) image.bufferView = buffers.raw(viewBytes(image.bufferView));
gltf.accessors = accessors;
gltf.asset = { ...gltf.asset, extras: { ...gltf.asset.extras, slimmed: `RootTwin scripts/slim_model.mjs, ${+(error * 1000).toFixed(2)} mm` } };
const use = (k, on) => { for (const f of ["extensionsUsed", "extensionsRequired"]) { const s = new Set(gltf[f]); if (on) s.add(k); else s.delete(k); gltf[f] = [...s]; if (!s.size) delete gltf[f]; } };
use("EXT_meshopt_compression", buffers.packed);
if (buffers.packed || accessors.some((a) => a.componentType === 5120)) use("KHR_mesh_quantization", true);
let bytes;
if (buffers.packed) bytes = writeGlb(output, gltf, buffers);
else {
  const bin = basename(output).replace(/\.gltf$/, ".bin");
  gltf.bufferViews = buffers.views; gltf.buffers = [{ uri: bin, byteLength: buffers.size }];
  writeFileSync(join(dirname(output), bin), buffers.bytes()); writeFileSync(output, JSON.stringify(gltf));
  bytes = buffers.size;
}
console.log(`${output.replace(/\\/g, "/").split("/").slice(-1)}: ${Math.round(before)} -> ${Math.round(after)} triangles, ${(bytes / 1024).toFixed(0)} KB, mesh scale ${metres.toFixed(4)} m per unit`);
