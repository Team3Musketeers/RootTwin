// Draws only what changed. While the camera rests, nearly the whole factory looks the same in every frame, and yet it used
// to be drawn again thirty times a second: that is what keeps the fan of a laptop running. Now each frame
//   1. compares every object with the last frame: place, geometry, instances, material, visibility
//   2. finds the 32-pixel tiles of the screen in which something changed, and wipes those
//   3. closes all other tiles (their depth is set to "nearest", so nothing can be drawn there and they keep their pixels)
//   4. draws the objects that reach into an open tile, exactly as always
// and draws nothing at all when nothing changed. The picture is the same, pixel for pixel; only the work is less.
//
// It needs a canvas that keeps its drawing buffer (`preserveDrawingBuffer`) and a view without sun shadows and
// post-processing, where a change in one place could show in another: the light tiers.
import { useEffect, useMemo } from "react";
import { advance, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { perfStats } from "./perf";
import { isReady } from "./startup";

export const TILE = 32;                                     // pixels
const MANY = 16384, SKIP = 1 << 28, REST = 2, DRIFT = 0.12;               // SKIP: camera layer of objects that no open tile needs; REST: frames a camera has to rest first; DRIFT: pixels
type Matte = THREE.MeshStandardMaterial & { stamp?: number; over?: { value: THREE.Vector4 }; matte?: { value: number }; gain?: { value: number } };
interface Rect { x0: number; y0: number; x1: number; y1: number }        // tiles, inclusive
interface Was { mat: THREE.Material | THREE.Material[]; at: Float32Array; made: number; rects: Rect[]; seen: number }

/** Everything of a material that the scene animates, as numbers. */
function look(x: THREE.Material, out: number[]): number[] {
  const m = x as Matte, c = m.color, e = m.emissive, o = m.over?.value;
  out.length = 0;
  // three.js draws a double-sided see-through material in two passes and raises its version each time: that is no change
  out.push(m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass ? 0 : m.version, m.opacity, m.visible ? 1 : 0, c?.r ?? 0, c?.g ?? 0, c?.b ?? 0, e?.r ?? 0, e?.g ?? 0, e?.b ?? 0, m.emissiveIntensity ?? 0, m.roughness ?? 0, m.metalness ?? 0, m.envMapIntensity ?? 0,
    m.map?.version ?? 0, m.map?.offset?.x ?? 0, m.map?.offset?.y ?? 0, m.emissiveMap?.version ?? 0, m.emissiveMap?.offset?.x ?? 0, m.emissiveMap?.offset?.y ?? 0, m.normalMap?.version ?? 0, m.roughnessMap?.version ?? 0, m.metalnessMap?.version ?? 0, m.aoMap?.version ?? 0, m.lightMap?.version ?? 0, o?.x ?? 0, o?.y ?? 0, o?.z ?? 0, o?.w ?? 0, m.matte?.value ?? 0, m.gain?.value ?? 0, m.stamp ?? 0);
  return out;
}
const equal = (a: ArrayLike<number>, b: ArrayLike<number>, eps: number) => { for (let i = 0; i < b.length; i++) if (Math.abs(a[i] - b[i]) > eps) return false; return true; };
/** Changes whenever the vertices, the triangles or the instances do. */
const made = (o: THREE.Mesh) => {
  const g = o.geometry, i = o as THREE.InstancedMesh;
  return g.id * 1e6 + (Number.isFinite(g.drawRange.count) ? g.drawRange.count * 0.01 : 0) + g.drawRange.start * 0.02 + ((g.attributes.position as THREE.BufferAttribute | undefined)?.version ?? 0) + (g.index?.version ?? 0) * 7 + (i.isInstancedMesh ? i.instanceMatrix.version * 13 + (i.instanceColor?.version ?? 0) * 17 + i.count * 0.001 : 0);
};
const drawn = (o: THREE.Object3D): o is THREE.Mesh => !!((o as THREE.Mesh).isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite);
/** Changes in ways that no number above shows (skins, own shaders, points), or is drawn through closed tiles. */
export function restless(o: THREE.Mesh) {
  const m = o.material as THREE.Material & { isShaderMaterial?: boolean };
  return (o as unknown as THREE.SkinnedMesh).isSkinnedMesh || !!(o as unknown as THREE.Points).isPoints || !!(o as unknown as THREE.Sprite).isSprite || !!o.morphTargetInfluences?.length || (!Array.isArray(m) && (!!m.isShaderMaterial || (!m.depthTest && m.transparent)));
}

const one = new THREE.Matrix4(), all = new THREE.Matrix4(), box = new THREE.Box3(), corner = new Float64Array(24), NEAR = 0.05;
/** The tiles that a box can touch: its corners on the screen (cut off where it reaches behind the camera) and a margin of
 *  two pixels. Null: not in the picture. */
export function tilesOf(b: THREE.Box3, world: THREE.Matrix4, camera: THREE.Camera, w: number, h: number): Rect | null {
  const cols = Math.ceil(w / TILE), rows = Math.ceil(h / TILE), e = all.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world).elements;
  let ax = Infinity, bx = -Infinity, ay = Infinity, by = -Infinity;
  const point = (x: number, y: number, k: number) => { const px = x / k, py = y / k; if (px < ax) ax = px; if (px > bx) bx = px; if (py < ay) ay = py; if (py > by) by = py; };
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? b.max.x : b.min.x, y = i & 2 ? b.max.y : b.min.y, z = i & 4 ? b.max.z : b.min.z, k = e[3] * x + e[7] * y + e[11] * z + e[15];
    corner[3 * i] = e[0] * x + e[4] * y + e[8] * z + e[12]; corner[3 * i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; corner[3 * i + 2] = k;
    if (k >= NEAR) point(corner[3 * i], corner[3 * i + 1], k);
  }
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) {                             // edges that pass the plane of the camera
    const j = i | bit, p = corner[3 * i + 2], q = corner[3 * j + 2];
    if (j === i || p < NEAR === q < NEAR) continue;
    const f = (NEAR - p) / (q - p);
    point(corner[3 * i] + (corner[3 * j] - corner[3 * i]) * f, corner[3 * i + 1] + (corner[3 * j + 1] - corner[3 * i + 1]) * f, NEAR);
  }
  if (ax === Infinity) return null;
  const tile = (n: number, size: number, more: number) => Math.floor(((n * 0.5 + 0.5) * size + more) / TILE);
  const x0 = tile(ax, w, -2), x1 = tile(bx, w, 2), y0 = tile(ay, h, -2), y1 = tile(by, h, 2);
  if (x1 < 0 || y1 < 0 || x0 >= cols || y0 >= rows) return null;
  return { x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(cols - 1, x1), y1: Math.min(rows - 1, y1) };
}

/** Squares of the screen, one instance per tile: wiped (background, far away) or closed (untouched, right in front). */
function squares() {
  const geometry = new THREE.InstancedBufferGeometry(), tile = new THREE.InstancedBufferAttribute(new Float32Array(2 * MANY), 2).setUsage(THREE.DynamicDrawUsage), stride = { value: new THREE.Vector2(1, 1) }, paint = { value: new THREE.Vector3() };
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); geometry.setIndex([0, 1, 2, 0, 2, 3]); geometry.setAttribute("tile", tile);
  const make = (z: string, colorWrite: boolean) => new THREE.ShaderMaterial({ uniforms: { stride, paint }, depthFunc: THREE.AlwaysDepth, toneMapped: false, colorWrite, fog: false,
    vertexShader: `attribute vec2 tile; uniform vec2 stride; void main() { gl_Position = vec4((tile + position.xy) * stride * 2.0 - 1.0, ${z}, 1.0); }`, fragmentShader: "uniform vec3 paint; void main() { gl_FragColor = vec4(paint, 1.0); }" });
  const wipe = make("1.0", true), close = make("-1.0", false), mesh = new THREE.Mesh(geometry, wipe), scene = new THREE.Scene(), camera = new THREE.Camera(), rgb = new THREE.Color();
  mesh.frustumCulled = false; scene.add(mesh); scene.matrixWorldAutoUpdate = false;
  return {
    draw(gl: THREE.WebGLRenderer, which: "wipe" | "close", tiles: number[], cols: number, w: number, h: number, background: THREE.Color | null) {
      if (!tiles.length) return;
      const n = Math.min(tiles.length, MANY), a = tile.array as Float32Array;
      for (let i = 0; i < n; i++) { a[2 * i] = tiles[i] % cols; a[2 * i + 1] = Math.floor(tiles[i] / cols); }
      tile.clearUpdateRanges(); tile.addUpdateRange(0, 2 * n); tile.needsUpdate = true;
      if (background) { background.getRGB(rgb, gl.outputColorSpace as THREE.ColorSpace); paint.value.set(rgb.r, rgb.g, rgb.b); }
      stride.value.set(TILE / w, TILE / h); geometry.instanceCount = n; mesh.material = which === "wipe" ? wipe : close;
      gl.render(scene, camera);
    },
    dispose() { geometry.dispose(); wipe.dispose(); close.dispose(); },
  };
}

export class ChangesOnly {
  /** For the statistics: share of the screen that was drawn in the last frame, frames that needed no drawing at all. */
  share = 1; skipped = 0;
  private squares = squares(); private size = new THREE.Vector2(); private sizeWas = new THREE.Vector2(); private view = new Float64Array(32); private light: number[] = []; private calm = 0; private frame = 0;
  private was = new Map<THREE.Object3D, Was>(); private mats = new Map<THREE.Material, { n: number[]; frame: number; changed: boolean }>(); private tmp: number[] = [];
  private dirty = new Uint8Array(0); private open = new Uint8Array(0);
  private eye = { world: new THREE.Matrix4(), lens: new THREE.Matrix4() }; private exact = false;             // the camera of the picture on the screen; exact: it is the real one

  draw(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.frame++;
    scene.updateMatrixWorld(); if (!camera.parent) camera.updateMatrixWorld();
    const auto = scene.matrixWorldAutoUpdate; scene.matrixWorldAutoUpdate = false;
    try {
      this.calm = this.moved(gl, scene, camera) || !(scene.background as THREE.Color | null)?.isColor ? 0 : this.calm + 1;
      if (this.calm < REST) { this.share = 1; if (this.was.size) this.forget(); gl.render(scene, camera); return; }
      // Soft landings of the camera end with a second of motion that nobody can see: the picture keeps its camera until the
      // real one is more than a fraction of a pixel away, or stands still.
      const own = camera.matrixWorldAutoUpdate, real = this.exact ? null : { world: camera.matrixWorld.clone(), lens: camera.projectionMatrix.clone() };
      if (real) { camera.matrixWorldAutoUpdate = false; camera.matrixWorld.copy(this.eye.world); camera.projectionMatrix.copy(this.eye.lens); camera.matrixWorldInverse.copy(this.eye.world).invert(); }
      this.film(gl, scene, camera);
      if (real) { camera.matrixWorldAutoUpdate = own; camera.matrixWorld.copy(real.world); camera.projectionMatrix.copy(real.lens); camera.matrixWorldInverse.copy(real.world).invert(); }
    } finally { scene.matrixWorldAutoUpdate = auto; }
  }
  /** The next frame is drawn in full. */
  forget() { this.was.clear(); this.mats.clear(); this.calm = 0; }
  dispose() { this.forget(); this.squares.dispose(); }

  private film(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const { x: w, y: h } = this.size, cols = Math.ceil(w / TILE), n = cols * Math.ceil(h / TILE), first = this.calm === REST;
    if (this.dirty.length !== n) { this.dirty = new Uint8Array(n); this.open = new Uint8Array(n); }
    this.dirty.fill(0);
    const { dirty, open, was } = this, objects: THREE.Mesh[] = [];
    const mark = (r: Rect) => { for (let y = r.y0; y <= r.y1; y++) dirty.fill(1, y * cols + r.x0, y * cols + r.x1 + 1); };
    scene.traverseVisible((o) => {
      if (o.layers.mask !== 1 || !drawn(o)) return;
      objects.push(o);
      const t = was.get(o), wild = restless(o);
      if (t && !wild && t.mat === o.material && t.made === made(o) && equal(o.matrixWorld.elements, t.at, 1e-6) && !this.painted(o.material)) { t.seen = this.frame; return; }
      t?.rects.forEach(mark);                                                 // where it was
      const rects = this.where(o, camera, w, h);
      rects.forEach(mark);                                                    // where it is
      was.set(o, { mat: o.material, at: Float32Array.from(o.matrixWorld.elements), made: made(o), rects, seen: this.frame });
      if (!t) this.painted(o.material);
    });
    for (const [o, t] of was) if (t.seen !== this.frame) { t.rects.forEach(mark); was.delete(o); }
    if (first) { this.share = 1; open.fill(1); gl.render(scene, camera); return; }                        // one full picture to start from
    const wiped: number[] = [], closed: number[] = [];
    for (let i = 0; i < n; i++) { if (dirty[i]) wiped.push(i); else if (open[i]) closed.push(i); open[i] = dirty[i]; }
    this.share = wiped.length / n;
    if (!wiped.length && !closed.length) { this.skipped++; return; }
    const clear = gl.autoClear, background = scene.background as THREE.Color;
    gl.autoClear = false;
    this.squares.draw(gl, "close", closed, cols, w, h, null);
    if (wiped.length) {
      this.squares.draw(gl, "wipe", wiped, cols, w, h, background);
      const reaches = (r: Rect) => { for (let y = r.y0; y <= r.y1; y++) for (let i = y * cols + r.x0; i <= y * cols + r.x1; i++) if (dirty[i]) return true; return false; };
      const away = objects.filter((o) => !was.get(o)!.rects.some(reaches));
      for (const o of away) o.layers.mask = SKIP;
      scene.background = null;
      gl.render(scene, camera);
      scene.background = background;
      for (const o of away) o.layers.mask = 1;
    }
    gl.autoClear = clear;
  }
  /** Did this material change since the last frame? Worked out once per frame, whoever uses it. */
  private painted(m: THREE.Material | THREE.Material[]): boolean {
    if (Array.isArray(m)) return m.map((x) => this.painted(x)).some(Boolean);
    let x = this.mats.get(m);
    if (!x) { this.mats.set(m, (x = { n: [...look(m, this.tmp)], frame: this.frame, changed: false })); return false; }
    if (x.frame !== this.frame) { x.frame = this.frame; x.changed = !equal(x.n, look(m, this.tmp), 1e-4); if (x.changed) x.n = [...this.tmp]; }
    return x.changed;
  }
  private where(o: THREE.Mesh, camera: THREE.Camera, w: number, h: number): Rect[] {
    const i = o as THREE.InstancedMesh, g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    if (i.count > 600 || (!o.frustumCulled && !i.isInstancedMesh)) return [{ x0: 0, y0: 0, x1: Math.ceil(w / TILE) - 1, y1: Math.ceil(h / TILE) - 1 }];
    if (!i.isInstancedMesh) { box.copy(g.boundingBox!); if ((o as unknown as THREE.SkinnedMesh).isSkinnedMesh) box.expandByScalar(box.max.distanceTo(box.min) * 0.3); const r = tilesOf(box, o.matrixWorld, camera, w, h); return r ? [r] : []; }
    const out: Rect[] = [];                                                     // each instance on its own: some are parked far away, or have no size
    for (let k = 0; k < i.count; k++) { i.getMatrixAt(k, one); if (!one.elements[0] && !one.elements[1] && !one.elements[2]) continue; const r = tilesOf(g.boundingBox!, one.premultiply(o.matrixWorld), camera, w, h); if (r) out.push(r); }
    return out;
  }
  /** Did the camera, the size of the picture or the light of the hall change since the last frame? */
  private moved(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const a = camera.matrixWorld.elements, b = camera.projectionMatrix.elements, view = this.view, now = this.tmp, ew = this.eye.world.elements, el = this.eye.lens.elements;
    gl.getDrawingBufferSize(this.size);
    let still = true, turn = 0, walk = 0, lens = 0;                            // still: exactly where it was in the last frame
    for (let i = 0; i < 16; i++) {
      if (Math.abs(view[i] - a[i]) > 1e-7 || Math.abs(view[i + 16] - b[i]) > 1e-7) still = false;
      view[i] = a[i]; view[i + 16] = b[i];
      if (i < 12) turn = Math.max(turn, Math.abs(a[i] - ew[i])); else walk = Math.max(walk, Math.abs(a[i] - ew[i]));
      lens = Math.max(lens, Math.abs(b[i] - el[i]));
    }
    const focal = (this.size.y / 2) * b[5], drift = (turn + walk / 3) * focal + lens * this.size.x;           // pixels; something three metres away
    let move = drift > DRIFT || (still && drift > 1e-4);                       // it stands: one last picture from exactly here
    if (move) { this.eye.world.copy(camera.matrixWorld); this.eye.lens.copy(camera.projectionMatrix); }
    this.exact = drift <= 1e-4 || move;
    if (!this.size.equals(this.sizeWas)) { this.sizeWas.copy(this.size); move = true; }
    now.length = 0;
    const back = scene.background as THREE.Color | null, fog = scene.fog as THREE.Fog | null;
    now.push(scene.environmentIntensity, scene.environment?.id ?? 0, gl.toneMappingExposure, back?.isColor ? back.getHex() : 0, fog?.color.getHex() ?? 0, fog?.near ?? 0, fog?.far ?? 0);
    for (const l of this.lamps(scene)) now.push(l.visible ? l.intensity : 0, l.color.r, l.color.g, l.color.b, (l as THREE.LightProbe).sh?.coefficients[0].x ?? 0, l.matrixWorld.elements[12], l.matrixWorld.elements[13], l.matrixWorld.elements[14]);
    if (now.length !== this.light.length || !equal(this.light, now, 1e-4)) { this.light = now.slice(); move = true; }
    return move;
  }
  private bulbs: THREE.Light[] = []; private looked = -1e9;
  private lamps(scene: THREE.Scene) {
    if (this.frame - this.looked > 60) { this.looked = this.frame; this.bulbs = []; scene.traverse((o) => { if ((o as THREE.Light).isLight) this.bulbs.push(o as THREE.Light); }); }
    return this.bulbs;
  }
}

let drawAll = false;                                        // measurements compare both ways
/** Put into a canvas on the light tiers: draws the picture instead of the canvas (priority 1). */
export function DrawChanges() {
  const { gl, scene } = useThree(), view = useMemo(() => new ChangesOnly(), []), kept = useMemo(() => !!gl.getContextAttributes()?.preserveDrawingBuffer, [gl]);
  useEffect(() => () => view.dispose(), [view]);
  useFrame(({ camera }) => {
    if (isReady() && !drawAll && kept) view.draw(gl, scene, camera); else { view.forget(); gl.render(scene, camera); }
    perfStats.still = drawAll || !kept ? 0 : 1 - view.share;
  }, 1);
  if (import.meta.env.DEV) Object.assign(window, { __still: view, __stage: { gl, scene, advance }, __stillOff: (off: boolean) => { drawAll = off; } });
  return null;
}
