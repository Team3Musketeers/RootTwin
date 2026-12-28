// Standard machine components as geometry, built to the same rules as the gears of cad.ts: real dimensions and curves
// (involute flanks, ISO 15 bearing rings, V-belt grooves, logarithmic impeller vanes), crisp edges, few triangles, and one
// convention: the shaft lies along +x through the origin, metres everywhere. No files to download.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { weld } from "./weld";

export type P2 = [number, number];
const TAU = Math.PI * 2, D = Math.PI / 180;

// ------------------------------------------------------------------ tools
/** Without triangles that have no area: nobody sees them, and their normals have no direction. */
function solid(g: THREE.BufferGeometry) {
  const p = g.attributes.position.array as Float32Array, keep: number[] = [];
  for (let i = 0; i < p.length; i += 9) {
    const ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-11) keep.push(i);
  }
  if (keep.length * 9 === p.length) return g;
  const out = new Float32Array(keep.length * 9);
  keep.forEach((i, k) => out.set(p.subarray(i, i + 9), k * 9));
  return new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(out, 3));
}
/** Crisp edges, smooth curves: corners sharper than `angle` keep one normal per face, the others are averaged. */
export function crease(g0: THREE.BufferGeometry, angle = 32): THREE.BufferGeometry {
  const g = solid(g0.index ? g0.toNonIndexed() : g0), p = g.attributes.position.array as Float32Array, n = p.length / 3, cos = Math.cos(angle * D);
  const face = new Float32Array(n), nor = new Float32Array(n * 3), at = new Map<string, number[]>();
  for (let i = 0; i < n; i += 3) {
    const a = i * 3, ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2], vx = p[a + 6] - p[a], vy = p[a + 7] - p[a + 1], vz = p[a + 8] - p[a + 2];
    const f = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];                       // length = twice the area: big faces weigh more
    for (let k = 0; k < 3; k++) {
      const j = i + k, key = `${Math.round(p[j * 3] * 2e4)},${Math.round(p[j * 3 + 1] * 2e4)},${Math.round(p[j * 3 + 2] * 2e4)}`, l = at.get(key);
      if (l) l.push(j); else at.set(key, [j]);
      nor[j * 3] = f[0]; nor[j * 3 + 1] = f[1]; nor[j * 3 + 2] = f[2];
    }
    face[i] = face[i + 1] = face[i + 2] = Math.hypot(f[0], f[1], f[2]) || 1;
  }
  const out = new Float32Array(n * 3);
  for (const l of at.values()) for (const j of l) {
    let x = 0, y = 0, z = 0;
    for (const k of l) {
      const c = (nor[j * 3] * nor[k * 3] + nor[j * 3 + 1] * nor[k * 3 + 1] + nor[j * 3 + 2] * nor[k * 3 + 2]) / (face[j] * face[k]);
      if (c > cos) { x += nor[k * 3]; y += nor[k * 3 + 1]; z += nor[k * 3 + 2]; }
    }
    const len = Math.hypot(x, y, z) || 1;
    out[j * 3] = x / len; out[j * 3 + 1] = y / len; out[j * 3 + 2] = z / len;
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute("position", new THREE.BufferAttribute(p, 3)); r.setAttribute("normal", new THREE.BufferAttribute(out, 3));
  return weld(r);
}
export const join = (...gs: THREE.BufferGeometry[]) => {
  const clean = gs.map((g) => { const x = new THREE.BufferGeometry(); x.setAttribute("position", g.attributes.position); x.setAttribute("normal", g.attributes.normal); x.setIndex(g.index ?? [...Array(g.attributes.position.count).keys()]); return x; });
  return mergeGeometries(clean, false)!;
};
export const move = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  return g.translate(x, y, z);
};

/** Turned part: a closed outline [x, radius] around the shaft. Written clockwise (outside left to right, inside back).
 *  `sweep` < 360 cuts a window into it and closes the cut faces, which is how rings and housings show their inside. */
export function turn(outline: P2[], o: { seg?: number; from?: number; sweep?: number; soft?: number } = {}): THREE.BufferGeometry {
  const seg = o.seg ?? 48, sweep = (o.sweep ?? 360) * D, from = (o.from ?? 0) * D, soft = Math.cos((o.soft ?? 35) * D), n = outline.length, full = sweep > TAU - 1e-6;
  const edge = outline.map((a, i) => { const b = outline[(i + 1) % n], dx = b[0] - a[0], dr = b[1] - a[1], l = Math.hypot(dx, dr); return { a, b, l, nx: l ? -dr / l : 0, nr: l ? dx / l : 0 }; });
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], k = Math.max(3, Math.round((seg * sweep) / TAU));
  edge.forEach((e, i) => {
    if (e.l < 1e-6 || (e.a[1] < 1e-6 && e.b[1] < 1e-6)) return;                                 // on the axis: nothing to see
    const near = (f: typeof e) => (f.l > 1e-6 && f.nx * e.nx + f.nr * e.nr > soft ? { x: f.nx + e.nx, r: f.nr + e.nr } : { x: e.nx, r: e.nr });
    const s = near(edge[(i + n - 1) % n]), t = near(edge[(i + 1) % n]), base = pos.length / 3;
    for (const [q, m] of [[e.a, s], [e.b, t]] as const) {
      const l = Math.hypot(m.x, m.r) || 1;
      for (let j = 0; j <= k; j++) { const a = from + (sweep * j) / k, c = Math.cos(a), z = Math.sin(a); pos.push(q[0], q[1] * c, q[1] * z); nor.push(m.x / l, (m.r / l) * c, (m.r / l) * z); }
    }
    for (let j = 0; j < k; j++) { const a = base + j, b = a + k + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  });
  if (!full) {                                                                                    // the two cut faces
    const tris = THREE.ShapeUtils.triangulateShape(outline.map(([x, r]) => new THREE.Vector2(x, r)), []);
    for (const [ang, side] of [[from, -1], [from + sweep, 1]] as const) {
      const base = pos.length / 3, c = Math.cos(ang), z = Math.sin(ang);
      for (const [x, r] of outline) { pos.push(x, r * c, r * z); nor.push(0, -z * side, c * side); }
      for (const [a, b, d] of tris) if (side > 0) idx.push(base + a, base + b, base + d); else idx.push(base + a, base + d, base + b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
/** Plain tube or disc with chamfered edges, from x0 to x1. */
export const ring = (x0: number, x1: number, ri: number, ro: number, ch = 0.0015, o = {}) => {
  const c = Math.min(ch, (x1 - x0) / 3, (ro - ri) / 3);
  return turn(ri > 1e-6 ? [[x0, ri + c], [x0, ro - c], [x0 + c, ro], [x1 - c, ro], [x1, ro - c], [x1, ri + c], [x1 - c, ri], [x0 + c, ri]] : [[x0, 0], [x0, ro - c], [x0 + c, ro], [x1 - c, ro], [x1, ro - c], [x1, 0]], o);
};
/** Outline in the plane across the shaft (z, y), pushed along the shaft from x0 to x1, edges broken by `bevel`. */
export function push(outline: P2[] | THREE.Shape, x0: number, x1: number, bevel = 0.0015, holes: P2[][] = []): THREE.BufferGeometry {
  const s = outline instanceof THREE.Shape ? outline : new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, x1 - x0 - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 16 });
  g.deleteAttribute("uv"); g.translate(0, 0, x0 + bevel);
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1));          // shape x -> -z, y -> y, depth -> +x: a rotation, faces stay outward
  return crease(g);
}
export const arc = (cz: number, cy: number, r: number, a0: number, a1: number, n: number): P2[] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cz + r * Math.cos(a), cy + r * Math.sin(a)]; });
export const circle = (r: number, n = 32, cz = 0, cy = 0): P2[] => arc(cz, cy, r, 0, TAU * (1 - 1 / n), n - 1);
/** Hexagon head screws on a circle around the shaft, heads towards +x. */
export function screws(radius: number, n: number, size: number, x = 0, from = 0) {
  const gs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const a = from * D + (i / n) * TAU, y = radius * Math.cos(a), z = radius * Math.sin(a);
    gs.push(move(ring(0, size * 0.25, 0, size * 1.25, 0.0004, { seg: 14 }), x, y, z), move(push(arc(0, 0, size, 0, TAU * (5 / 6), 5), size * 0.25, size * 1.1, size * 0.12), x, y, z));
  }
  return join(...gs);
}

// ------------------------------------------------------------------ rolling bearing
export interface Rings { d: number; D: number; B: number; balls: number; ball: number }          // metres
/** Raceway groove on a ring: a shallow arc of the ball's radius. */
const groove = (r: number, ball: number, deep: number, out: boolean): P2[] => {
  const h = Math.sqrt(Math.max(1e-9, (ball / 2) ** 2 - (ball / 2 - deep) ** 2)), n = 8, pts: P2[] = [];
  for (let i = 0; i <= n; i++) { const x = -h + (2 * h * i) / n, y = Math.sqrt((ball / 2) ** 2 - x * x) - (ball / 2 - deep); pts.push([x, out ? r + y : r - y]); }
  return pts;
};
export function outerRing(b: Rings, o = {}) {
  const w = b.B / 2, R = b.D / 2, pitch = (b.d + b.D) / 4, ri = pitch + b.ball / 2 - b.ball * 0.14, c = b.B * 0.06;
  return turn([[-w, ri + c / 2], [-w, R - c], [-w + c, R], [w - c, R], [w, R - c], [w, ri + c / 2], [w - c / 2, ri], ...groove(ri, b.ball, b.ball * 0.14, true).reverse(), [-w + c / 2, ri]], { seg: 72, ...o });
}
export function innerRing(b: Rings, o = {}) {
  const w = b.B / 2, r = b.d / 2, pitch = (b.d + b.D) / 4, ro = pitch - b.ball / 2 + b.ball * 0.14, c = b.B * 0.06;
  return turn([[-w, r + c], [-w, ro - c / 2], [-w + c / 2, ro], ...groove(ro, b.ball, b.ball * 0.14, false), [w - c / 2, ro], [w, ro - c / 2], [w, r + c], [w - c, r], [-w + c, r]], { seg: 64, ...o });
}
export const pitchOf = (b: Rings) => (b.d + b.D) / 4;
export function ballSet(b: Rings, detail = 1) {
  const p = pitchOf(b), one = new THREE.SphereGeometry(b.ball / 2, detail ? 28 : 14, detail ? 18 : 9);
  return join(...Array.from({ length: b.balls }, (_, i) => { const a = (i / b.balls) * TAU; return one.clone().translate(0, p * Math.cos(a), p * Math.sin(a)); }));
}
/** Pressed steel cage: two wavy ribbons that hold the balls apart. */
export function cage(b: Rings) {
  const p = pitchOf(b), n = b.balls * 14, half = b.ball * 0.15, t = b.ball * 0.05, gs: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU, phase = ((i % 14) / 14 - 0) * TAU, wave = Math.max(0, Math.cos(phase)) ** 0.6 * b.ball * 0.4 + t, c = Math.cos(a), s = Math.sin(a);
      for (const [dx, dr] of [[0, -half], [0, half], [t, half], [t, -half]]) pos.push(side * (wave + dx), (p + dr) * c, (p + dr) * s);
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b2 = i * 4 + ((k + 1) % 4), c = a + 4, d = b2 + 4; if (side > 0) idx.push(a, c, b2, b2, c, d); else idx.push(a, b2, c, b2, d, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    gs.push(crease(g, 50));
  }
  return join(...gs);
}

// ------------------------------------------------------------------ couplings
/** One half of a jaw coupling: hub, three claws towards +x, set screw. */
export function jawHub(R: number, bore: number, len: number, claw: number) {
  const claws = Array.from({ length: 3 }, (_, i) => { const m = i * 120, w = 19; return push([...arc(0, 0, R, (m - w) * D, (m + w) * D, 10), ...arc(0, 0, R * 0.46, (m + w * 0.8) * D, (m - w * 0.8) * D, 6)], len, len + claw, R * 0.02); });
  return join(turn([[0, bore], [0, R * 0.72], [R * 0.05, R * 0.76], [len - R * 0.34, R * 0.76], [len - R * 0.26, R - R * 0.04], [len - R * 0.22, R], [len, R], [len, bore]], { seg: 56 }), ...claws);
}
/** The elastic star between the claws: six rounded legs. */
export function spider(R: number, t: number) {
  const pts: P2[] = [];
  for (let i = 0; i < 6; i++) {
    const m = (i * 60 + 30) * D, w = 9 * D, neck = R * 0.4;
    pts.push([neck * Math.cos(m - w * 1.9), neck * Math.sin(m - w * 1.9)]);
    pts.push(...arc(Math.cos(m) * R * 0.82, Math.sin(m) * R * 0.82, R * 0.15, m - 80 * D, m + 80 * D, 8));
    pts.push([neck * Math.cos(m + w * 1.9), neck * Math.sin(m + w * 1.9)]);
  }
  return push(pts, -t / 2, t / 2, t * 0.1, [circle(R * 0.24, 24)]);
}

// ------------------------------------------------------------------ belt drive
const V = { top: 0.017, deep: 0.013, pitch: 0.021 };                                               // section SPB: 16.3 mm wide, 13 mm deep
export function pulley(R: number, grooves: number, bore: number) {
  const w = grooves * V.pitch + 0.008, x0 = -w / 2, out: P2[] = [[x0, R * 0.86], [x0, R - 0.002], [x0 + 0.002, R]];
  for (let i = 0; i < grooves; i++) { const c = x0 + 0.004 + V.pitch * (i + 0.5); out.push([c - V.top / 2, R], [c - V.top * 0.27, R - V.deep - 0.002], [c + V.top * 0.27, R - V.deep - 0.002], [c + V.top / 2, R]); }
  out.push([-x0 - 0.002, R], [-x0, R - 0.002], [-x0, R * 0.86]);
  const web = R > 0.09 ? w * 0.18 : w * 0.4, hub = Math.max(bore * 1.75, 0.03);
  return turn([...out, [web, R * 0.8], [web, hub], [w / 2 + 0.006, hub * 0.94], [w / 2 + 0.006, bore], [-w / 2 - 0.006, bore], [-w / 2 - 0.006, hub * 0.94], [-web, hub], [-web, R * 0.8]], { seg: 72 });
}
/** The way of a belt around two pulleys whose shafts are `dist` apart in z: points with their outward normal. */
export function beltPath(R1: number, R2: number, dist: number, sag = 0, n = 26) {
  const b = Math.asin((R2 - R1) / dist), pts: { y: number; z: number; ny: number; nz: number }[] = [];
  const turnAt = (cz: number, R: number, a0: number, a1: number) => { for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; pts.push({ z: cz + R * Math.cos(a), y: R * Math.sin(a), nz: Math.cos(a), ny: Math.sin(a) }); } };
  const straight = () => { const from = pts[pts.length - 1]; return (to: { y: number; z: number; ny: number; nz: number }, k: number) => { for (let i = 1; i < 12; i++) { const f = i / 12; pts.push({ z: from.z + (to.z - from.z) * f, y: from.y + (to.y - from.y) * f - 4 * f * (1 - f) * k, nz: from.nz, ny: from.ny }); } }; };
  turnAt(0, R1, Math.PI / 2 + b, (3 * Math.PI) / 2 - b);                                           // round the small one, bottom strand, round the big one, top strand
  straight()({ z: dist + R2 * Math.cos(-Math.PI / 2 - b), y: R2 * Math.sin(-Math.PI / 2 - b), nz: 0, ny: 0 }, sag * 0.6);
  turnAt(dist, R2, -Math.PI / 2 - b, Math.PI / 2 + b);
  straight()(pts[0], sag);
  return pts;
}
export function vBelt(R1: number, R2: number, dist: number, x: number, sag = 0) {
  const path = beltPath(R1, R2, dist, sag), n = path.length, pos: number[] = [], idx: number[] = [], sec: [number, number][] = [[-V.top / 2, 0.0015], [V.top / 2, 0.0015], [V.top * 0.29, -V.deep + 0.002], [-V.top * 0.29, -V.deep + 0.002]];
  for (const p of path) for (const [dx, dr] of sec) pos.push(x + dx, p.y + p.ny * dr, p.z + p.nz * dr);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + ((k + 1) % 4), c = ((i + 1) % n) * 4 + k, d = ((i + 1) % n) * 4 + ((k + 1) % 4); idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return crease(g, 40);
}
export const BELT = V;

// ------------------------------------------------------------------ roller chain
/** ISO 606, type 16B (m): pitch, diameter of the rollers, room between the inner plates, height of the plates, pin. */
export const CHAIN = { pitch: 0.0254, roller: 0.01588, wide: 0.01702, plate: 0.021, pin: 0.00828 };
const STEP = 0.02548;                                                                               // the same pitch measured along the curve on which the rollers lie
export const pitchRadius = (z: number) => CHAIN.pitch / (2 * Math.sin(Math.PI / z));
/** Toothed wheel for that chain: the rollers lie in round seats. `gap`: where the first seat is, 0 towards -z, PI towards +z. */
export function sprocket(z: number, bore: number, gap = 0) {
  const R = pitchRadius(z), e = 0.001, rs = CHAIN.roller * 0.505 + e, half = Math.PI / z, w = CHAIN.wide * 0.475, hub = bore * 1.6, foot = R - CHAIN.roller * 0.72, pts: P2[] = [];       // e: push() makes everything that much bigger
  const flank: P2[] = [[R + 0.0005, 0.00435 - e], [R + 0.0032, 0.0033 - e], [R + 0.0058 - e, 0.0017 - e]], on = (q: number, a: number) => pts.push([q * Math.cos(a), q * Math.sin(a)]);       // radius, half the width of the tooth there
  for (let k = 0; k < z; k++) {
    const g = gap + k * 2 * half, c = Math.cos(g), s = Math.sin(g);
    for (let i = 0; i <= 6; i++) { const b = (62 / 3) * (i - 3) * D, u = R - rs * Math.cos(b), v = rs * Math.sin(b); pts.push([u * c - v * s, u * s + v * c]); }
    for (const [q, t] of flank) on(q, g + half - t / q);
    for (const [q, t] of [...flank].reverse()) on(q, g + half + t / q);
  }
  const mid = (hub + foot) / 2, r = (foot - hub) * 0.34, light = r > 0.009 ? Array.from({ length: 5 }, (_, i) => circle(r, 16, mid * Math.cos((i / 5) * TAU + 0.3), mid * Math.sin((i / 5) * TAU + 0.3))) : [];       // big wheels are made lighter
  return join(push(pts, -w, w, e, [circle(bore, 40), ...light]), ring(-0.023, 0.023, bore, hub, 0.002, { seg: 44 }));
}
/** How many links it takes for wheels about `near` metres apart, and how far apart they then stand exactly. */
export function chainDrive(z1: number, z2: number, near = 0.34) {
  const R1 = pitchRadius(z1), R2 = pitchRadius(z2), long = (d: number) => { const b = Math.asin((R2 - R1) / d); return 2 * d * Math.cos(b) + Math.PI * (R1 + R2) + 2 * b * (R2 - R1); }, links = 2 * Math.round(long(near) / STEP / 2);
  let lo = near - 0.06, hi = near + 0.06;
  for (let i = 0; i < 40; i++) { const d = (lo + hi) / 2; if (long(d) < links * STEP) lo = d; else hi = d; }
  return { links, dist: lo };
}
/** The way of the rollers, 8 points (y, z) per link: from the far side of the small wheel over its top to the big one and back below.
 *  A worn chain is `longer` (0.03 = 3 %): it rides that much higher on the teeth, and its slack side hangs through in a parabola.
 *  `lag`: by how many teeth the big wheel then stays behind. */
export function chainWay(z1: number, z2: number, longer = 0) {
  const { links, dist } = chainDrive(z1, z2), R1 = pitchRadius(z1) * (1 + longer), R2 = pitchRadius(z2) * (1 + longer), step = STEP * (1 + longer), b = Math.asin((R2 - R1) / dist), low = dist * Math.cos(b), F = (m: number) => (m * Math.hypot(1, m) + Math.asinh(m)) / 2;
  // it leaves the small wheel t1 behind its top and meets the big one t2 before its top; the slope of a parabola changes evenly
  const slack = (t1: number) => {
    let lo = -1.2, hi = 1.4; const y1 = R1 * Math.cos(t1), z = R1 * Math.sin(t1), m1 = -Math.tan(t1);
    for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2; if ((m1 + Math.tan(t)) / 2 < (R2 * Math.cos(t) - y1) / (dist - R2 * Math.sin(t) - z)) lo = t; else hi = t; }
    const m2 = Math.tan(lo), wide = dist - R2 * Math.sin(lo) - z, bend = m2 - m1;
    return { t2: lo, y1, z, m1, m2, wide, long: Math.abs(bend) < 1e-6 ? wide * Math.hypot(1, m1) : (wide / bend) * (F(m2) - F(m1)) };
  };
  let lo = -b, hi = 1.2;
  if (longer > 1e-6) for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2, s = slack(t); if (R1 * (t + Math.PI - b) + s.long + R2 * (Math.PI + b + s.t2) + low < links * step) lo = t; else hi = t; }
  const s = slack(lo), dense: P2[] = [], round = (cz: number, R: number, a0: number, a1: number) => { for (let i = 0; i <= 60; i++) { const a = a0 + ((a1 - a0) * i) / 60; dense.push([R * Math.cos(a), cz + R * Math.sin(a)]); } };
  round(0, R1, -Math.PI / 2, lo);
  for (let i = 1; i < 60; i++) { const f = i / 60; dense.push([s.y1 + s.wide * (s.m1 * f + ((s.m2 - s.m1) * f * f) / 2), s.z + s.wide * f]); }
  round(dist, R2, -s.t2, Math.PI + b); round(0, R1, Math.PI + b, 1.5 * Math.PI);
  const far = [0]; for (let i = 1; i < dense.length; i++) far.push(far[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const n = links * 8, way = new Float32Array(n * 2);
  for (let i = 0, k = 0; i < n; i++) { const at = (far[far.length - 1] * i) / n; while (far[k + 1] < at) k++; const f = (at - far[k]) / (far[k + 1] - far[k]); way[i * 2] = dense[k][0] + (dense[k + 1][0] - dense[k][0]) * f; way[i * 2 + 1] = dense[k][1] + (dense[k + 1][1] - dense[k][1]) * f; }
  return { way, links, dist, lag: links / 2 - (R1 * (Math.PI / 2 - b) + low + R2 * (Math.PI / 2 + b)) / step };
}
/** A roller chain on two wheels. `lay` puts every link where it is when the small wheel has turned by `turn` (radians). */
export function rollerChain(z1: number, z2: number) {
  const p = STEP, h = CHAIN.plate / 2 - 0.0005, half = CHAIN.wide / 2, tube = (r: number, w: number, seg: number, open: boolean) => new THREE.CylinderGeometry(r, r, w, seg, 1, open).rotateZ(-Math.PI / 2);
  const plate = (x: number, t: number) => push([...arc(p / 2, 0, h, -58 * D, 58 * D, 5), [0, h * 0.72], ...arc(-p / 2, 0, h, 122 * D, 238 * D, 5), [0, -h * 0.72]], x, x + t, 0.0005), plates = (x: number, t: number) => [plate(x, t), plate(-x - t, t)];
  const roll = [-1, 1].map((s) => tube(CHAIN.roller / 2, CHAIN.wide, 14, true).translate(0, 0, (s * p) / 2)), pins = [-1, 1].map((s) => tube(CHAIN.pin / 2, 0.0355, 8, false).translate(0, 0, (s * p) / 2));
  const kinds = [join(...plates(half, 0.0038), ...roll), join(...plates(half + 0.0041, 0.0031), ...pins)].map((g) => { g.translate(0, 0, p / 2); return { p: g.attributes.position.array as Float32Array, n: g.attributes.normal.array as Float32Array, i: g.index!.array, count: g.attributes.position.count }; });       // inner link with its rollers, outer link with its pins
  const { links } = chainDrive(z1, z2), pair = kinds[0].count + kinds[1].count, pos = new Float32Array((links / 2) * pair * 3), nor = new Float32Array(pos.length), idx: number[] = [];
  for (let l = 0, v = 0; l < links; l++) { const k = kinds[l % 2]; for (let i = 0; i < k.i.length; i++) idx.push(v + k.i[i]); v += k.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); g.setIndex(idx);
  let way = chainWay(z1, z2).way, was = [NaN, 0]; const n = links * 8, a = [0, 0], b = [0, 0];
  const at = (i: number, to: number[]) => { const u = (((i * 8) % n) + n) % n, k = Math.floor(u), f = u - k, m = (k + 1) % n; to[0] = way[k * 2] + (way[m * 2] - way[k * 2]) * f; to[1] = way[k * 2 + 1] + (way[m * 2 + 1] - way[k * 2 + 1]) * f; };
  const lay = (turn: number, longer = 0) => {
    if (turn === was[0] && longer === was[1]) return;
    if (longer !== was[1]) way = chainWay(z1, z2, longer).way;
    was = [turn, longer];
    for (let l = 0, o = 0; l < links; l++) {
      const k = kinds[l % 2]; at(l + (turn * z1) / TAU, a); at(l + 1 + (turn * z1) / TAU, b);
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]), ey = (b[0] - a[0]) / d, ez = (b[1] - a[1]) / d;
      for (let i = 0; i < k.count * 3; i += 3, o += 3) {                                           // a turn around the shaft's direction that lays z along the way
        const y = k.p[i + 1], z = k.p[i + 2], v = k.n[i + 1], w = k.n[i + 2];
        pos[o] = k.p[i]; pos[o + 1] = a[0] + y * ez + z * ey; pos[o + 2] = a[1] - y * ey + z * ez; nor[o] = k.n[i]; nor[o + 1] = v * ez + w * ey; nor[o + 2] = w * ez - v * ey;
      }
    }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
  };
  lay(0);
  return { g, lay };
}

// ------------------------------------------------------------------ tubes and hoses
export type P3 = [number, number, number];
/** Straight pieces from corner to corner, every corner rounded with radius r: how a tube is bent. */
export function bent(corners: P3[], r: number, n = 8): P3[] {
  const v = corners.map((c) => new THREE.Vector3(...c)), out: P3[] = [corners[0]];
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i - 1].clone().sub(v[i]).normalize(), b = v[i + 1].clone().sub(v[i]).normalize(), half = a.angleTo(b) / 2, c = a.clone().add(b).normalize().multiplyScalar(r / Math.sin(half)), d = r / Math.tan(half), s = a.multiplyScalar(d).sub(c), e = b.multiplyScalar(d).sub(c), w = Math.PI - 2 * half;
    for (let k = 0; k <= n; k++) { const f = Math.sin((1 - k / n) * w) / Math.sin(w), g = Math.sin((k / n) * w) / Math.sin(w); out.push([v[i].x + c.x + s.x * f + e.x * g, v[i].y + c.y + s.y * f + e.y * g, v[i].z + c.z + s.z * f + e.z * g]); }
  }
  out.push(corners[corners.length - 1]);
  return out;
}
/** A tube along a way, its wall from ri to ro, both ends closed. Its round is counted in degrees from the side `up`: with `from` and
 *  `sweep` only a part of it is made, and one sees what lies inside. */
export function pipe(way: P3[], ri: number, ro: number, o: { around?: number; up?: P3; from?: number; sweep?: number; soft?: number } = {}) {
  const n = way.length, sweep = (o.sweep ?? 360) * D, from = (o.from ?? 0) * D, m = Math.max(3, Math.round(((o.around ?? 20) * sweep) / TAU)), row = 2 * (m + 1), p = way.map((q) => new THREE.Vector3(...q)), up = new THREE.Vector3(...(o.up ?? [0, 0, 1])), t = new THREE.Vector3(), b = new THREE.Vector3(), pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < n; i++) {
    t.copy(p[Math.min(n - 1, i + 1)]).sub(p[Math.max(0, i - 1)]).normalize(); up.addScaledVector(t, -up.dot(t)).normalize(); b.crossVectors(t, up);       // the frame goes along without a twist
    for (const r of [ro, ri]) for (let j = 0; j <= m; j++) { const a = from + (sweep * j) / m, c = r * Math.cos(a), s = r * Math.sin(a); pos.push(p[i].x + up.x * c + b.x * s, p[i].y + up.y * c + b.y * s, p[i].z + up.z * c + b.z * s); }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * row, q = a + m + 1;
    for (let j = 0; j < m; j++) { idx.push(a + j, a + j + 1, a + j + row, a + j + 1, a + j + row + 1, a + j + row); if (ri > 1e-6) idx.push(q + j, q + j + row, q + j + 1, q + j + 1, q + j + row, q + j + row + 1); }
    if (sweep < TAU - 1e-6) idx.push(a, a + row, q, q, a + row, q + row, a + m, q + m, a + m + row, q + m, q + m + row, a + m + row);       // the two cut faces
  }
  for (const [i, s] of [[0, 1], [n - 1, 0]]) for (let j = 0; j < m; j++) { const a = i * row + j, q = a + m + 1; if (s) idx.push(a, q, a + 1, a + 1, q, q + 1); else idx.push(a, a + 1, q, a + 1, q + 1, q); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return crease(g, o.soft ?? 40);
}

// ------------------------------------------------------------------ pump
/** One bent blade that stands on a plate at x = 0, from radius r0 to R, leaning back by `wrap` against the turn. `wide`: its width
 *  at a share f of the way out. The curve is a logarithmic spiral: the flow meets every bit of it at the same angle. */
function blade(r0: number, R: number, from: number, wrap: number, wide: (f: number) => number, t: number, n = 16) {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, r = r0 * (R / r0) ** f, a = from - wrap * f, slope = Math.atan2(Math.log(R / r0), -wrap), w = wide(f), k = t * (0.5 + Math.min(1, f * 6, (1 - f) * 8) * 0.5);
    const c = Math.cos(a), s = Math.sin(a), dy = -Math.sin(a + slope) * k, dz = Math.cos(a + slope) * k;                     // across the vane
    pos.push(0, r * c - dy, r * s - dz, w, r * c - dy, r * s - dz, w, r * c + dy, r * s + dz, 0, r * c + dy, r * s + dz);
  }
  for (let i = 0; i < n; i++) for (let q = 0; q < 4; q++) { const a = i * 4 + q, b = i * 4 + ((q + 1) % 4); idx.push(a, a + 4, b, b, a + 4, b + 4); }
  idx.push(0, 1, 2, 0, 2, 3); const e = n * 4; idx.push(e, e + 2, e + 1, e, e + 3, e + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return crease(g, 40);
}
/** Closed impeller without its front plate: back plate, hub and backward curved vanes. */
export function impeller(R: number, width: number, vanes: number, bore: number) {
  const back = turn([[0, bore], [0, R], [-0.004, R], [-0.006, R * 0.6], [-0.012, R * 0.3], [-0.018, bore * 1.7], [-0.018, bore]].reverse() as P2[], { seg: 64 }), hub = turn([[0, 0], [0, bore * 1.7], [width * 0.75, bore * 1.25], [width * 1.02, bore * 0.6], [width * 1.06, 0]], { seg: 32 });
  return join(back, hub, ...Array.from({ length: vanes }, (_, v) => blade(R * 0.36, R, (v / vanes) * TAU, 115 * D, (f) => width * (1 - 0.42 * f), Math.max(0.0025, R * 0.022))));
}
// ------------------------------------------------------------------ radial fan
/** Wheel of a radial fan: back plate with its hub, bent blades, and the cover ring that narrows from the inlet to the rim. */
export const BLOWER = { eye: 0.62, root: 0.68, rim: 0.7, wrap: 36 };                                 // inlet and blade root as a share of the radius, width at the rim, lean of the blades (degrees)
export function blower(R: number, width: number, blades: number, bore: number) {
  const re = R * BLOWER.eye, rim = width * BLOWER.rim, r0 = R * BLOWER.root, t = 0.0032, hub = bore * 1.62, wide = (r: number) => width - ((width - rim) * (r - re)) / (R - re);
  return join(ring(-0.0045, 0, hub * 0.9, R, 0.001, { seg: 72 }),
    turn([[-0.02, bore], [-0.02, hub - 0.002], [-0.018, hub], [0.012, hub], [0.02, hub * 0.94], [0.034, hub * 0.8], [0.04, hub * 0.78], [0.042, hub * 0.74], [0.042, bore]], { seg: 44 }),
    turn([[rim, R], [rim + t, R], [width + t * 1.4, re + t * 2.2], [width + 0.006, re + t], [width + 0.013, re + t], [width + 0.013, re], [width, re]], { seg: 72, soft: 30 }),
    ...Array.from({ length: blades }, (_, v) => blade(r0, R * 0.99, (v / blades) * TAU, BLOWER.wrap * D, (f) => wide(r0 * ((R * 0.99) / r0) ** f) + 0.0004, 0.0019, 12)));
}
/** Casing of a radial fan across the shaft, for push(): a spiral that gives the air more room with every degree of the turn, then
 *  lets it out upwards. `grow`: how much wider it is after a full turn, `out`: the same outline moved outwards (sheet, lip). */
export function scroll(r: number, grow: number, top: number, out = 0, n = 64): P2[] {
  const a0 = -36 * D, a1 = 270 * D, tongue = r * Math.sin(a0) + out, pts: P2[] = [[tongue, top]];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n, q = r + (grow * (a - a0)) / TAU + out; if (a > 0 || q * Math.sin(a) >= tongue - 1e-9) pts.push([q * Math.sin(a), q * Math.cos(a)]); }
  pts.push([pts[pts.length - 1][0], top]);
  return pts.map(([z, y]) => [-z, y]);                                                              // push() turns the picture over: written like this it opens the way the wheel turns, from y to z
}
/** The bent sheet between the two side walls of that casing. */
export const scrollSheet = (r: number, grow: number, top: number, x0: number, x1: number, t = 0.004) => push([...scroll(r, grow, top, t), ...scroll(r, grow, top).reverse()], x0, x1, 0);
/** Spiral casing: its section grows around the wheel and leaves upwards. `open`: the front half is cut away. */
export function volute(R: number, r0: number, r1: number, open: boolean) {
  const nT = 56, nP = 14, pos: number[] = [], idx: number[] = [], a0 = open ? 90 * D : -140 * D, a1 = 220 * D, wall = 0.007;
  const at = (th: number, ph: number, grow: number) => { const f = th / TAU, r = (r0 + (r1 - r0) * f), Rc = R + r * 0.92, q = r + grow, a = Math.PI / 2 - th; return [Math.sin(ph) * -q, (Rc + q * Math.cos(ph)) * Math.sin(a), (Rc + q * Math.cos(ph)) * Math.cos(a)]; };
  for (const grow of [wall, 0]) for (let i = 0; i <= nT; i++) for (let j = 0; j <= nP; j++) pos.push(...at((i / nT) * TAU, a0 + ((a1 - a0) * j) / nP - (open ? 0 : 0), grow));
  const row = nP + 1, half = (nT + 1) * row;
  for (let i = 0; i < nT; i++) for (let j = 0; j < nP; j++) { const a = i * row + j, b = a + 1, c = a + row, d = c + 1; idx.push(a, b, c, b, d, c, half + a, half + c, half + b, half + b, half + c, half + d); }
  for (let i = 0; i < nT; i++) for (const j of [0, nP]) { const a = i * row + j, c = a + row; if (j) idx.push(a, half + a, c, half + a, half + c, c); else idx.push(a, c, half + a, half + a, c, half + c); }    // the cut lips
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return crease(g, 45);
}

// ------------------------------------------------------------------ motor
export function finFrame(R: number, x0: number, x1: number, fins = 44) {
  const gs: THREE.BufferGeometry[] = [ring(x0, x1, R * 0.86, R, 0.002, { seg: 64 })], h = R * 0.17;
  for (let i = 0; i < fins; i++) {
    const a = (i / fins) * TAU, up = Math.cos(a);
    if (up > 0.9 || up < -0.86) continue;                                                       // room for the terminal box and the feet
    gs.push(move(new THREE.BoxGeometry(x1 - x0 - 0.02, h, R * 0.022).translate((x0 + x1) / 2, R + h / 2 - 0.002, 0), 0, 0, 0, a));
  }
  return join(...gs);
}
export function statorCore(R: number, r: number, x0: number, x1: number, slots = 24, o: { from?: number; sweep?: number } = {}) {
  const sweep = (o.sweep ?? 360) * D, from = (o.from ?? 0) * D, n = Math.round((slots * sweep) / TAU), pts: P2[] = [], polar = (rr: number, a: number): P2 => [-rr * Math.sin(a), rr * Math.cos(a)];
  for (let i = 0; i <= 48; i++) pts.push(polar(R, from + (sweep * i) / 48));
  for (let i = n - 1; i >= 0; i--) { const a = from + (sweep * (i + 0.5)) / n, w = (sweep / n) * 0.27, deep = r + (R - r) * 0.55; pts.push(polar(r, a + w * 1.6), polar(r, a + w * 0.5), polar(deep, a + w * 0.8), polar(deep, a - w * 0.8), polar(r, a - w * 0.5), polar(r, a - w * 1.6)); }
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  return push(s, x0, x1, 0.0008);
}
/** Copper end turns: a thick bundle that rises and falls from slot to slot. */
export function windings(r: number, thick: number, x: number, dir: number, slots = 24) {
  const n = slots * 6, m = 10, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, lump = 1 + 0.1 * Math.cos(a * slots) + 0.05 * Math.cos(a * slots * 2 + 1); for (let j = 0; j <= m; j++) { const p = (j / m) * TAU, q = thick * lump; pos.push(x + dir * (thick * 0.9 + q * 1.15 * Math.cos(p)), (r + q * Math.sin(p)) * Math.cos(a), (r + q * Math.sin(p)) * Math.sin(a)); } }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + 1, c = a + m + 1, d = c + 1; if (dir > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return crease(g, 70);
}
export function rotor(R: number, x0: number, x1: number, bars = 28) {
  const gs: THREE.BufferGeometry[] = [ring(x0, x1, 0, R * 0.985, 0.001, { seg: 56 })], skew = 14 * D, n = 5;
  for (let i = 0; i < bars; i++) {                                                               // slightly twisted aluminium bars
    const pos: number[] = [], idx: number[] = [], w = (TAU / bars) * 0.2;
    for (let k = 0; k <= n; k++) { const x = x0 + ((x1 - x0) * k) / n, a = (i / bars) * TAU + (skew * k) / n; for (const [da, rr] of [[-w, R * 0.98], [-w, R * 1.004], [w, R * 1.004], [w, R * 0.98]]) pos.push(x, rr * Math.cos(a + da), rr * Math.sin(a + da)); }
    for (let k = 0; k < n; k++) for (let q = 0; q < 3; q++) { const a = k * 4 + q, b = a + 1; idx.push(a, a + 4, b, b, a + 4, b + 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); gs.push(crease(g));
  }
  return join(...gs);
}
export function fan(R: number, x: number, blades = 9) {
  const gs = [ring(x - 0.012, x + 0.016, 0, R * 0.3, 0.002, { seg: 28 }), ring(x - 0.012, x - 0.008, R * 0.28, R * 0.95, 0.0005, { seg: 40 })];
  for (let i = 0; i < blades; i++) gs.push(move(new THREE.BoxGeometry(0.036, R * 0.66, 0.004).translate(x + 0.008, R * 0.62, 0), 0, 0, 0, (i / blades) * TAU));
  return join(...gs);
}

// ------------------------------------------------------------------ filter, screw thread, springs
/** Folded filter paper: a star with many teeth. */
export const pleats = (R: number, r: number, x0: number, x1: number, n = 46) => push(Array.from({ length: n * 2 }, (_, i): P2 => { const a = (i / (n * 2)) * TAU, q = i % 2 ? r : R; return [q * Math.cos(a), q * Math.sin(a)]; }), x0, x1, 0.0004, [circle(r * 0.82, 30)]);
/** Round thread of a ball screw: the groove is modelled in the profile, not drawn on. */
export function thread(R: number, pitch: number, x0: number, x1: number, deep: number) {
  const turns = (x1 - x0) / pitch, around = 24, along = Math.ceil(turns * 8), pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= along; i++) for (let j = 0; j <= around; j++) {
    const x = x0 + ((x1 - x0) * i) / along, a = (j / around) * TAU, ph = (((x - x0) / pitch - j / around) % 1 + 1) % 1, dip = Math.sqrt(Math.max(0, 1 - ((ph - 0.5) / 0.33) ** 2)), r = R - deep * dip;
    pos.push(x, r * Math.cos(a), r * Math.sin(a));
  }
  for (let i = 0; i < along; i++) for (let j = 0; j < around; j++) { const a = i * (around + 1) + j, b = a + 1, c = a + around + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return join(crease(g, 60), ring(x0 - 0.0005, x0, 0, R - deep * 0.4, 0, { seg: 26 }), ring(x1, x1 + 0.0005, 0, R - deep * 0.4, 0, { seg: 26 }));
}

// ------------------------------------------------------------------ gearbox housing
/** Outline of a cover that hugs two wheels lying side by side (upper half): the curve a belt around both would take. */
const hug = (r1: number, r2: number, a: number, n = 14): P2[] => { const b = Math.asin((r2 - r1) / a); return [...arc(0, 0, r1, Math.PI, Math.PI / 2 + b, n), ...arc(a, 0, r2, Math.PI / 2 + b, 0, n)]; };
export function gearCover(r1: number, r2: number, a: number, w: number, t = 0.009) {
  const out = hug(r1 + t, r2 + t, a), inn = hug(r1, r2, a).reverse(), side = (x0: number, x1: number, bores: number[]) => push([...out, ...bores.length ? arc(a, 0, bores[1], 0, Math.PI, 14).slice(0) : [], ...arc(0, 0, bores[0], 0, Math.PI, 14)], x0, x1, 0.0015);
  const lip = (z0: number, z1: number) => push([[z0, 0], [z1, 0], [z1, 0.011], [z0, 0.011]], -w / 2 - t, w / 2 + t, 0.001);
  return join(push([...out, ...inn], -w / 2, w / 2, 0), side(-w / 2 - t, -w / 2, [0.034, 0.046]), side(w / 2, w / 2 + t, [0.034, 0.046]), lip(-r1 - t - 0.02, -r1 - t + 0.002), lip(a + r2 + t - 0.002, a + r2 + t + 0.02));
}
export function gearSump(r1: number, r2: number, a: number, w: number, deep: number, t = 0.009) {
  const z0 = -r1 - t, z1 = a + r2 + t, out: P2[] = [[z0, 0], [z0, -deep + 0.03], [z0 + 0.03, -deep], [z1 - 0.03, -deep], [z1, -deep + 0.03], [z1, 0]], inn: P2[] = [[z1 - t, 0], [z1 - t, -deep + 0.032], [z1 - 0.034, -deep + t], [z0 + 0.034, -deep + t], [z0 + t, -deep + 0.032], [z0 + t, 0]];
  const side = (x0: number, x1: number) => push([...out, ...arc(a, 0, 0.046, 0, -Math.PI, 14), ...arc(0, 0, 0.034, 0, -Math.PI, 14)], x0, x1, 0.0015), foot = (z: number) => push([[z - 0.03, -deep - 0.012], [z + 0.03, -deep - 0.012], [z + 0.03, -deep + 0.004], [z - 0.03, -deep + 0.004]], -w / 2 - 0.04, w / 2 + 0.04, 0.002);
  const lip = (z: number, zz: number) => push([[z, -0.011], [zz, -0.011], [zz, 0], [z, 0]], -w / 2 - t, w / 2 + t, 0.001), rib = (z: number, s: number) => move(new THREE.BoxGeometry(0.008, deep * 0.72, 0.02), s * (w / 2 + t + 0.003), -deep * 0.55, -z);
  return join(push([...out, ...inn], -w / 2, w / 2, 0), side(-w / 2 - t, -w / 2), side(w / 2, w / 2 + t), foot(z0 + 0.045), foot(z1 - 0.045), lip(z0 - 0.02, z0 + 0.002), lip(z1 - 0.002, z1 + 0.02), ...[-1, 1].flatMap((s) => [rib(a * 0.35, s), rib(a + r2 * 0.75, s)]));
}
