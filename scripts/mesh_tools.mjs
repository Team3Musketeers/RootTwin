// Shared by cad_to_glb.mjs (CAD export -> .glb) and slim_model.mjs (lighter copy of a downloaded model): simplification,
// shading and glTF writing. Uses only packages the frontend already installs (three, meshoptimizer).
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const req = createRequire(new URL("../frontend/package.json", import.meta.url));
export const load = (id) => import(pathToFileURL(req.resolve(id)));
export const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = await load("meshoptimizer");
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);

/** Fewer triangles, no surface moved by more than `error` (same unit as the positions). */
export function simplify(pos, idx, error) {
  return MeshoptSimplifier.simplify(idx, pos, 3, 0, error / MeshoptSimplifier.getScale(pos, 3), [])[0];
}
/** Triangles without an area have no normal either (black pixels): dropped. */
export function solid(pos, idx, area = 1e-11) {
  const keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) > area) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  return Uint32Array.from(keep);
}
/** Smooth normals, split where two faces meet at more than `degrees`. Returns new vertices: `from` = the vertex each one copies. */
export function shade(pos, idx, degrees = 35) {
  const crease = Math.cos((degrees * Math.PI) / 180), nt = idx.length / 3, fn = new Float32Array(nt * 3), around = new Map();
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    fn[t * 3] = uy * vz - uz * vy; fn[t * 3 + 1] = uz * vx - ux * vz; fn[t * 3 + 2] = ux * vy - uy * vx;               // length = 2 x area
    for (let k = 0; k < 3; k++) { const v = idx[t * 3 + k]; if (!around.has(v)) around.set(v, []); around.get(v).push(t); }
  }
  const len = (t) => Math.hypot(fn[t * 3], fn[t * 3 + 1], fn[t * 3 + 2]) || 1, L = Float32Array.from({ length: nt }, (_, t) => len(t));
  const from = [], n = [], out = new Uint32Array(idx.length), seen = new Map();
  for (let i = 0; i < idx.length; i++) {
    const t = Math.floor(i / 3), v = idx[i];
    let x = 0, y = 0, z = 0;
    for (const u of around.get(v)) {
      const dot = (fn[t * 3] * fn[u * 3] + fn[t * 3 + 1] * fn[u * 3 + 1] + fn[t * 3 + 2] * fn[u * 3 + 2]) / (L[t] * L[u]);
      if (dot >= crease) { x += fn[u * 3]; y += fn[u * 3 + 1]; z += fn[u * 3 + 2]; }
    }
    const l = Math.hypot(x, y, z) || 1, q = [x / l, y / l, z / l].map((c) => Math.round(c * 127)), k = `${v},${q}`;
    let j = seen.get(k);
    if (j === undefined) { j = from.length; seen.set(k, j); from.push(v); n.push(...q); }
    out[i] = j;
  }
  return { from, nor: new Int8Array(n), idx: out };
}
/** Triangle and vertex order for the GPU caches; `idx` is rewritten in place, remap[old vertex] = new vertex (0xffffffff = unused). */
export const reorder = (idx) => MeshoptEncoder.reorderMesh(idx, true, true);

/** glTF buffers under construction: every view meshopt-compressed (`packed`, for .glb) or plain (.gltf + .bin). */
export class Buffers {
  chunks = []; views = []; size = 0; plain = 0;
  constructor(packed) { this.packed = packed; }
  push(data) {
    const at = this.size, pad = (4 - (data.length % 4)) % 4;
    this.chunks.push(data, new Uint8Array(pad)); this.size += data.length + pad;
    return at;
  }
  view(source, count, stride, mode, target) {
    const extra = mode === "ATTRIBUTES" ? { byteStride: stride } : {};
    if (!this.packed) this.views.push({ buffer: 0, byteOffset: this.push(source), byteLength: count * stride, ...extra, target });
    else {
      const data = MeshoptEncoder.encodeGltfBuffer(source, count, stride, mode);
      this.views.push({ buffer: 1, byteOffset: this.plain, byteLength: count * stride, ...extra, target,
        extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: this.push(data), byteLength: data.length, byteStride: stride, count, mode } } });
      this.plain += count * stride + ((4 - ((count * stride) % 4)) % 4);
    }
    return this.views.length - 1;
  }
  /** Bytes copied as they are (an embedded picture). */
  raw(data) { this.views.push({ buffer: 0, byteOffset: this.push(data), byteLength: data.length }); return this.views.length - 1; }
  indices(idx, vertices) {
    const wide = vertices > 65535, data = wide ? idx : Uint16Array.from(idx);
    return { bufferView: this.view(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), idx.length, wide ? 4 : 2, "TRIANGLES", 34963), componentType: wide ? 5125 : 5123, count: idx.length, type: "SCALAR" };
  }
  bytes() { return Buffer.concat(this.chunks); }
}
/** `gltf` must be complete except its buffers. Returns the file size. */
export function writeGlb(out, gltf, buffers) {
  gltf.bufferViews = buffers.views;
  gltf.buffers = [{ byteLength: buffers.size }, { byteLength: buffers.plain, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  const json = Buffer.from(JSON.stringify(gltf)), jpad = Buffer.alloc((4 - (json.length % 4)) % 4, 0x20), bin = buffers.bytes(), head = Buffer.alloc(12), h1 = Buffer.alloc(8), h2 = Buffer.alloc(8);
  head.write("glTF", 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + jpad.length + 8 + bin.length, 8);
  h1.writeUInt32LE(json.length + jpad.length, 0); h1.write("JSON", 4); h2.writeUInt32LE(bin.length, 0); h2.write("BIN\0", 4);
  const file = Buffer.concat([head, h1, json, jpad, h2, bin]);
  writeFileSync(out, file);
  return file.length;
}
