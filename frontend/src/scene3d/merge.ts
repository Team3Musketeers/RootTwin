// Static geometry merged into few draw calls. The shop floor is made of hundreds of parts that never move on their own;
// drawn one by one they cost the browser and the GPU driver far more than their triangles do. Here they become one mesh
// whose vertices carry their own finish (aTint: sRGB colour + glow, aSurf: roughness, metalness, relief, grime), drawn
// with the single material of paint.ts. A part can still be taken out of the merged mesh (it is highlighted, lifted off,
// seen through...) and put back, and parts too small to see from far away are left out of the draw.
import * as THREE from "three";

/** Surface of a part: sRGB colour, roughness, metalness, strength of the relief map, glow (self-lit), floor grime. */
export interface Finish { color: THREE.ColorRepresentation; rough: number; metal: number; relief?: number; glow?: number; grime?: boolean }
/** `finish` colours the whole piece, unless its geometry brings its own vertex colours (`color`, or aTint + aSurf). */
export interface Piece { id: string; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; finish: Finish; cast?: boolean }

const GLOW_MAX = 4;                        // aTint.w = 1 (see paint.ts)
const col = new THREE.Color(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
const byte = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 255);

/** The two packed finish attributes of one vertex. */
export function packFinish(f: Finish) {
  col.set(f.color).convertLinearToSRGB();
  return { tint: [byte(col.r), byte(col.g), byte(col.b), byte((f.glow ?? 0) / GLOW_MAX)], surf: [byte(f.rough), byte(f.metal), byte(f.relief ?? 0), f.grime ? 255 : 0] };
}
/** Writes the finish of every vertex of `g` into tint / surf, starting at vertex `at`. */
function writeFinish(g: THREE.BufferGeometry, f: Finish, tint: Uint8Array, surf: Uint8Array, at: number) {
  const { aTint, aSurf, color, position } = g.attributes as Record<string, THREE.BufferAttribute | undefined>, own = packFinish(f), count = position!.count;
  if (aTint && aSurf) { tint.set(aTint.array.subarray(0, count * 4), at * 4); surf.set(aSurf.array.subarray(0, count * 4), at * 4); return; }
  const same = (to: Uint8Array, rgba: number[]) => new Uint32Array(to.buffer, to.byteOffset + at * 4, count).fill(new Uint32Array(new Uint8Array(rgba).buffer)[0]);
  same(tint, own.tint); same(surf, own.surf);
  if (color) for (let i = 0, r = -1, gr = -1, b = -1; i < count; i++) {
    const x = color.getX(i), y = color.getY(i), z = color.getZ(i), k = (at + i) * 4;
    if (x !== r || y !== gr || z !== b) { r = x; gr = y; b = z; col.setRGB(x, y, z).convertLinearToSRGB(); }        // neighbours mostly share their colour
    tint[k] = byte(col.r); tint[k + 1] = byte(col.g); tint[k + 2] = byte(col.b);
  }
}
/** The same geometry (shared buffers) with its finish in the vertices, to draw one part on its own with the paint material. */
export function painted(g: THREE.BufferGeometry, f: Finish) {
  const count = g.attributes.position.count, tint = new Uint8Array(count * 4), surf = new Uint8Array(count * 4), out = new THREE.BufferGeometry();
  writeFinish(g, f, tint, surf, 0);
  out.setAttribute("position", g.attributes.position);
  out.setAttribute("normal", g.attributes.normal);
  out.setAttribute("aTint", new THREE.BufferAttribute(tint, 4, true));
  out.setAttribute("aSurf", new THREE.BufferAttribute(surf, 4, true));
  if (g.index) out.setIndex(g.index);
  out.boundingSphere = ball(g);
  return out;
}

/** The numbers of an attribute when they can be read as they are (not quantised, not interleaved). */
const plain = (a: THREE.BufferAttribute) => (a.normalized || (a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? null : a.array);
/** computeBoundingSphere() of three.js when it is missing, without a call per vertex: start-up handles a million of them. */
export function ball(g: THREE.BufferGeometry) {
  if (g.boundingSphere) return g.boundingSphere;
  const position = g.attributes.position as THREE.BufferAttribute, p = plain(position), end = position.count * 3;
  if (!p || position.itemSize !== 3 || !end) { g.computeBoundingSphere(); return g.boundingSphere!; }
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, r = 0;
  for (let i = 0; i < end; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  for (let i = 0; i < end; i += 3) { const x = p[i] - cx, y = p[i + 1] - cy, z = p[i + 2] - cz, d = x * x + y * y + z * z; if (d > r) r = d; }
  return (g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(r)));
}

const countOf = (g: THREE.BufferGeometry) => g.index?.count ?? g.attributes.position.count;
/** Positions and normals of `g` through `m`, as plain metres (getX() also reads quantised glTF attributes). */
function writeShape(g: THREE.BufferGeometry, m: THREE.Matrix4, pos: Float32Array, nor: Float32Array, at: number) {
  const { position, normal } = g.attributes as Record<string, THREE.BufferAttribute>;
  const e = m.elements, f = nm.getNormalMatrix(m).elements, p = plain(position), q = normal ? plain(normal) : null;
  for (let i = 0, j = 0, k = at * 3; i < position.count; i++, j += 3, k += 3) {
    const x = p ? p[j] : position.getX(i), y = p ? p[j + 1] : position.getY(i), z = p ? p[j + 2] : position.getZ(i);
    pos[k] = e[0] * x + e[4] * y + e[8] * z + e[12];
    pos[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    pos[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    let a = 0, b = 0, c = 0;
    if (normal) {
      const u = q ? q[j] : normal.getX(i), v = q ? q[j + 1] : normal.getY(i), w = q ? q[j + 2] : normal.getZ(i);
      a = f[0] * u + f[3] * v + f[6] * w; b = f[1] * u + f[4] * v + f[7] * w; c = f[2] * u + f[5] * v + f[8] * w;
    }
    const l = Math.sqrt(a * a + b * b + c * c);
    if (l > 1e-12) { nor[k] = a / l; nor[k + 1] = b / l; nor[k + 2] = c / l; }
    else { nor[k] = 0; nor[k + 1] = 1; nor[k + 2] = 0; }           // never a zero normal: it shades to NaN
  }
}
function writeIndex(g: THREE.BufferGeometry, m: THREE.Matrix4, idx: Uint16Array | Uint32Array, at: number, base: number) {
  const c = countOf(g), index = g.index;
  for (let i = 0; i < c; i++) idx[at + i] = base + (index ? index.getX(i) : i);
  if (m.determinant() < 0) for (let i = at; i + 2 < at + c; i += 3) { const a = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = a; }   // mirrored: faces stay outward
}
function alloc(gs: THREE.BufferGeometry[]) {
  const nv = gs.reduce((a, g) => a + g.attributes.position.count, 0), ni = gs.reduce((a, g) => a + countOf(g), 0);
  return { nv, pos: new Float32Array(nv * 3), nor: new Float32Array(nv * 3), idx: nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni) };
}
function assemble(pos: Float32Array, nor: Float32Array, idx: Uint16Array | Uint32Array) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  ball(g);
  return g;
}

/** Merge painted pieces into one indexed geometry in the given order; `ranges` = where each piece sits in the index. */
export function mergePieces(pieces: Piece[]) {
  const { nv, pos, nor, idx } = alloc(pieces.map((p) => p.geometry));
  const tint = new Uint8Array(nv * 4), surf = new Uint8Array(nv * 4), ranges: { start: number; count: number }[] = [];
  let v0 = 0, i0 = 0;
  for (const p of pieces) {
    const count = countOf(p.geometry);
    writeShape(p.geometry, p.matrix, pos, nor, v0);
    writeFinish(p.geometry, p.finish, tint, surf, v0);
    writeIndex(p.geometry, p.matrix, idx, i0, v0);
    ranges.push({ start: i0, count });
    v0 += p.geometry.attributes.position.count; i0 += count;
  }
  const g = assemble(pos, nor, idx);
  g.setAttribute("aTint", new THREE.BufferAttribute(tint, 4, true));
  g.setAttribute("aSurf", new THREE.BufferAttribute(surf, 4, true));
  return { geometry: g, ranges };
}
/** Merge meshes that share one textured material: positions, normals and UVs. */
export function mergeTextured(items: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[]) {
  const { nv, pos, nor, idx } = alloc(items.map((x) => x.geometry)), uv = new Float32Array(nv * 2);
  let v0 = 0, i0 = 0;
  for (const { geometry: g, matrix } of items) {
    const t = g.attributes.uv as THREE.BufferAttribute | undefined, count = g.attributes.position.count;
    writeShape(g, matrix, pos, nor, v0);
    writeIndex(g, matrix, idx, i0, v0);
    if (t) for (let i = 0; i < count; i++) { uv[(v0 + i) * 2] = t.getX(i); uv[(v0 + i) * 2 + 1] = t.getY(i); }
    v0 += count; i0 += countOf(g);
  }
  const g = assemble(pos, nor, idx);
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

const MIN_PX = 1;                          // a part whose radius covers less than this on screen is not drawn
const CAST_R = 0.1;                        // parts smaller than this (m) cast no shadow
const size = new THREE.Vector2(), eye = new THREE.Vector3();

/** One mesh for many fixed parts. Pieces are stored biggest first, so "only what is big enough" is a shorter draw. */
export class PartBatch {
  readonly mesh: THREE.Mesh;
  private slot = new Map<string, { start: number; count: number }>();
  private out = new Set<string>();
  private full: Uint16Array | Uint32Array;
  private radius: number[];
  private end: number[];
  private casters = 0;                     // index count of the shadow pass

  constructor(pieces: Piece[], material: THREE.Material) {
    const sized = pieces.map((p) => ({ p, r: ball(p.geometry).radius * p.matrix.getMaxScaleOnAxis() })).sort((a, b) => b.r - a.r);
    const { geometry, ranges } = mergePieces(sized.map((x) => x.p));
    this.full = (geometry.index!.array as Uint16Array | Uint32Array).slice();
    this.radius = sized.map((x) => x.r);
    this.end = ranges.map((r) => r.start + r.count);
    sized.forEach((x, i) => {
      this.slot.set(x.p.id, ranges[i]);
      if (x.r > CAST_R && x.p.cast !== false) this.casters = this.end[i];      // up to the last big part that casts
    });
    const mesh = this.mesh = new THREE.Mesh(geometry, material);
    this.shadow(true); mesh.receiveShadow = true;
    mesh.raycast = () => undefined;        // clicks go to the parts themselves
    mesh.userData.noCull = mesh.userData.helper = true;                        // culled per part here; not part of a part's box
    mesh.matrixAutoUpdate = false;
    mesh.onBeforeRender = (renderer, _scene, camera) => { geometry.drawRange.count = this.visibleCount(renderer, camera); };
    mesh.onBeforeShadow = () => { geometry.drawRange.count = this.casters; };
    mesh.onAfterShadow = () => { geometry.drawRange.count = Infinity; };
  }
  shadow(on: boolean) { this.mesh.castShadow = on && this.casters > 0; }
  /** Take a part out of the merged mesh (it is drawn on its own) or put it back. */
  set(id: string, shown: boolean) {
    const s = this.slot.get(id);
    if (!s || this.out.has(id) !== shown) return;
    const index = this.mesh.geometry.index!, a = index.array as Uint16Array;
    if (shown) { this.out.delete(id); a.set(this.full.subarray(s.start, s.start + s.count), s.start); }
    else { this.out.add(id); a.fill(this.full[s.start], s.start, s.start + s.count); }   // zero-area triangles
    index.addUpdateRange(s.start, s.count);
    index.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); }

  private visibleCount(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    const bs = this.mesh.geometry.boundingSphere!, m = this.mesh.matrixWorld;
    eye.setFromMatrixPosition(camera.matrixWorld);
    const scale = m.getMaxScaleOnAxis(), d = Math.max(0.05, v.copy(bs.center).applyMatrix4(m).distanceTo(eye) - bs.radius * scale);
    const px = (camera.projectionMatrix.elements[5] * renderer.getSize(size).y) / 2 / d * scale;   // pixels per metre at the nearest point
    const r = this.radius;
    if (r[r.length - 1] * px >= MIN_PX) return Infinity;
    let lo = 0, hi = r.length;                                     // first piece that is too small
    while (lo < hi) { const mid = (lo + hi) >> 1; if (r[mid] * px >= MIN_PX) lo = mid + 1; else hi = mid; }
    return lo ? this.end[lo - 1] : 0;
  }
}

/** Fixed instances of one geometry: matrices are written once, nothing runs per frame (drei's <Instances> keeps one
 *  scene object per instance and uploads them all every frame). */
export function staticInstances(geometry: THREE.BufferGeometry, material: THREE.Material, at: THREE.Matrix4[], cast = true) {
  const m = new THREE.InstancedMesh(geometry, material, at.length);
  at.forEach((x, i) => m.setMatrixAt(i, x));
  m.instanceMatrix.needsUpdate = true;
  m.computeBoundingSphere();
  m.castShadow = cast; m.receiveShadow = true;
  m.raycast = () => undefined;
  m.matrixAutoUpdate = false;
  return m;
}
export const trs = (pos: readonly number[] = [0, 0, 0], rot: readonly number[] = [0, 0, 0], scale: readonly number[] = [1, 1, 1]) =>
  new THREE.Matrix4().compose(new THREE.Vector3(pos[0], pos[1], pos[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])), new THREE.Vector3(scale[0], scale[1], scale[2]));
