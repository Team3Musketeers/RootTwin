// Geometry of the factory hall in world coordinates, as painted pieces (merge.ts) grouped by when they are seen:
//   back, left   walls with their windows, doors and pipes: hidden when the camera is behind them, cast no shadow
//   racks, plant high-bay racks and their loads; guard fences, catwalk, bollards: cast shadows
//   inside       roof trusses, luminaires, front columns and facade: only while the camera is in the hall (cutaway otherwise)
//   marks        paint on the floor
// Same finishes as the "Last Warning" workshop, so both pages show one factory.
import * as THREE from "three";
import { AGV_PATH, HALL, RACK, ST } from "../twin/layout";
import { trs, type Finish, type Piece } from "./merge";

const F = {
  clad: { color: "#8b9ba6", rough: 0.6, metal: 0.12, relief: 0.1 },
  rib: { color: "#9aaab4", rough: 0.55, metal: 0.15 },
  plinth: { color: "#9aa1a5", rough: 0.85, metal: 0, relief: 0.6 },
  iron: { color: "#34495a", rough: 0.5, metal: 0.2, relief: 0.25 },
  steel: { color: "#80909a", rough: 0.36, metal: 0.72, relief: 0.1 },
  deck: { color: "#5c6a75", rough: 0.6, metal: 0.45, relief: 0.5 },
  paint: { color: "#dca01a", rough: 0.45, metal: 0.06, relief: 0.25 },
  shutter: { color: "#7f909c", rough: 0.5, metal: 0.35 },
  window: { color: "#d0efff", rough: 0.3, metal: 0, glow: 0.75 },
  lamp: { color: "#f4f9ff", rough: 0.4, metal: 0, glow: 2.2 },
  exit: { color: "#1fae66", rough: 0.4, metal: 0, glow: 1.1 },
  cable: { color: "#1f2429", rough: 0.85, metal: 0 },
  red: { color: "#a44431", rough: 0.45, metal: 0.15 },
  blue: { color: "#2456a6", rough: 0.42, metal: 0.15, relief: 0.25, grime: true },
  orange: { color: "#dd6b1c", rough: 0.45, metal: 0.1, relief: 0.25 },
  wood: { color: "#a57f4e", rough: 0.88, metal: 0, relief: 0.8 },
  cartonA: { color: "#b1916b", rough: 0.9, metal: 0, relief: 0.2 },
  cartonB: { color: "#c3a680", rough: 0.9, metal: 0, relief: 0.2 },
  tape: { color: "#dcc9a3", rough: 0.5, metal: 0 },
  // floor paint, a little worn (matte)
  lane: { color: "#b98a17", rough: 0.8, metal: 0 },
  white: { color: "#b4b2a8", rough: 0.82, metal: 0 },
  guide: { color: "#2f7f92", rough: 0.8, metal: 0 },
  joint: { color: "#4a545c", rough: 0.9, metal: 0 },
} satisfies Record<string, Finish>;

const BOX = new THREE.BoxGeometry(), up = new THREE.Vector3(0, 1, 0);
const rods = new Map<number, THREE.CylinderGeometry>();
const rod = (sides: number) => { if (!rods.has(sides)) rods.set(sides, new THREE.CylinderGeometry(1, 1, 1, sides)); return rods.get(sides)!; };

/** Collects pieces; everything is a scaled box or rod, so the vertex buffers stay small. */
class Kit {
  readonly pieces: Piece[] = [];
  constructor(private cast = true) {}
  add(geometry: THREE.BufferGeometry, finish: Finish, matrix: THREE.Matrix4) { this.pieces.push({ id: String(this.pieces.length), geometry, finish, matrix, cast: this.cast }); }
  box(f: Finish, x: number, y: number, z: number, w: number, h: number, d: number, rot?: [number, number, number]) { this.add(BOX, f, trs([x, y, z], rot, [w, h, d])); }
  /** Round bar between two points. */
  bar(f: Finish, a: [number, number, number], b: [number, number, number], r: number, sides = 10) {
    const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), l = d.length();
    this.add(rod(sides), f, new THREE.Matrix4().compose(p.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(up, d.normalize()), new THREE.Vector3(r, l, r)));
  }
  /** Flat paint on the floor, `level` keeps overlapping paint apart. */
  mark(f: Finish, x: number, z: number, w: number, d: number, yaw = 0, level = 0) { this.box(f, x, 0.004 + level * 0.003, z, w, 0.002, d, [0, yaw, 0]); }
}

const { x0, x1, z0, z1, height: H } = HALL, CX = (x0 + x1) / 2, CZ = (z0 + z1) / 2, W = x1 - x0, D = z1 - z0;
export const COLUMNS = Array.from({ length: Math.round(W / 10) + 1 }, (_, i) => x0 + i * 10);
/** H-section column on its base plate. */
function column(k: Kit, x: number, z: number, h: number, base = true) {
  for (const s of [-1, 1]) k.box(F.iron, x, h / 2, z + s * 0.185, 0.4, h, 0.03);
  k.box(F.iron, x, h / 2, z, 0.04, h, 0.34);
  k.box(F.paint, x, 0.75, z, 0.42, 1.1, 0.42);                                   // impact protection at truck height
  if (base) plate(k, x, z);
}
function plate(k: Kit, x: number, z: number) {
  k.box(F.iron, x, 0.02, z, 0.7, 0.04, 0.7);
  for (const dx of [-0.28, 0.28]) for (const dz of [-0.28, 0.28]) k.bar(F.steel, [x + dx, 0.03, z + dz], [x + dx, 0.09, z + dz], 0.022, 6);
}

const cladding = (k: Kit, alongX: boolean) => {
  // ribbed sheets on a concrete plinth, a band of daylight panels under the eaves
  const [u0, len, at] = alongX ? [x0, W, z0] : [z0, D, x0], mid = u0 + len / 2;
  const put = (f: Finish, u: number, y: number, out: number, w: number, h: number, t: number) => alongX ? k.box(f, u, y, at + out, w, h, t) : k.box(f, at + out, y, u, t, h, w);
  put(F.clad, mid, H / 2, 0, len, H, 0.2);
  for (let u = u0 + 0.25; u < u0 + len; u += 0.5) put(F.rib, u, H / 2 + 0.55, 0.12, 0.09, H - 1.1, 0.05);
  put(F.plinth, mid, 0.55, 0.16, len, 1.1, 0.14);
  put(F.iron, mid, 8.35, 0.13, len, 1.95, 0.08);
  for (let b = 0; b * 10 + 10 <= len; b++) for (let i = 0; i < 5; i++) put(F.window, u0 + b * 10 + 1.35 + i * 1.825, 8.35, 0.18, 1.7, 1.7, 0.05);
  put(F.iron, mid, H + 0.06, 0, len + 0.3, 0.12, 0.36);                              // parapet
};
function left() {
  const k = new Kit(false);
  cladding(k, false);
  return k.pieces;
}
function back() {
  const k = new Kit(false);
  cladding(k, true);
  for (const x of COLUMNS) column(k, x, z0 + 0.35, H);
  // roller shutters with bollards, a personnel door with its exit sign
  for (const x of [-31, 19]) {
    k.box(F.iron, x, 2.45, z0 + 0.2, 4.9, 4.9, 0.2);
    for (let j = 0; j < 22; j++) k.box(F.shutter, x, 0.12 + j * 0.21, z0 + 0.32, 4.4, 0.185, 0.07);
    k.box(F.steel, x, 4.95, z0 + 0.4, 5, 0.5, 0.45);
    for (const dx of [-2.75, 2.75]) bollard(k, x + dx, z0 + 0.9);
  }
  k.box(F.iron, -16.9, 1.12, z0 + 0.22, 1.25, 2.24, 0.12); k.box(F.steel, -16.9, 1.08, z0 + 0.29, 1.02, 2.06, 0.05); k.box(F.iron, -16.5, 1.05, z0 + 0.35, 0.16, 0.03, 0.05);
  k.box(F.exit, -16.9, 2.52, z0 + 0.3, 0.7, 0.24, 0.06);
  // service pipes on brackets (water, fire main, air), over the whole wall
  const runs: [Finish, number, number][] = [[F.steel, 6.05, 0.075], [F.red, 6.35, 0.085], [F.steel, 6.66, 0.065], [F.blue, 6.9, 0.05]];
  for (const [f, y, r] of runs) k.bar(f, [x0 + 0.3, y, z0 + 0.62], [x1, y, z0 + 0.62], r, 12);
  for (let x = x0 + 2.5; x < x1; x += 5) k.box(F.iron, x, 6.48, z0 + 0.38, 0.06, 1.15, 0.42);
  // cable ladder on wall brackets, fed by the PLC cabinets below it
  const [a, b, y, z] = [-27, 15.5, 3.74, z0 + 0.85];
  for (const s of [-1, 1]) k.box(F.steel, (a + b) / 2, y, z + s * 0.2, b - a, 0.09, 0.02);
  for (let x = a + 0.15; x < b; x += 0.4) k.box(F.steel, x, y - 0.03, z, 0.04, 0.02, 0.4);
  for (const dz of [-0.11, -0.05, 0.02, 0.09]) k.bar(F.cable, [a, y + 0.01, z + dz], [b, y + 0.01, z + dz], 0.022, 6);
  for (let x = a + 1.25; x < b; x += 2.5) { k.box(F.iron, x, y - 0.075, z0 + 0.6, 0.05, 0.05, 1.0); k.bar(F.iron, [x, y - 0.5, z0 + 0.12], [x, y - 0.1, z0 + 0.8], 0.018, 6); }
  return k.pieces;
}

function bollard(k: Kit, x: number, z: number) {
  k.bar(F.paint, [x, 0, z], [x, 1.05, z], 0.085, 14);
  for (const y of [0.42, 0.78]) k.bar(F.iron, [x, y, z], [x, y + 0.12, z], 0.087, 14);
}

function racks() {
  const k = new Kit(), top = RACK.levels * RACK.level + 0.4;
  for (const x of RACK.xs) {
    for (let b = 0; b <= RACK.bays; b++) {
      const z = RACK.z0 + b * RACK.bay;
      for (const dx of [-RACK.depth / 2, RACK.depth / 2]) { k.box(F.blue, x + dx, top / 2, z, 0.1, top, 0.09); k.box(F.iron, x + dx, 0.01, z, 0.18, 0.02, 0.16); }
      for (let y = 0.5, i = 0; y < top - 0.8; y += 0.9, i++) {                                 // frame bracing
        const s = i % 2 ? 1 : -1;
        k.bar(F.steel, [x + s * (RACK.depth / 2 - 0.05), y, z], [x - s * (RACK.depth / 2 - 0.05), y + 0.9, z], 0.016, 6);
      }
    }
    for (const z of [RACK.z0 - 0.35, RACK.z0 + RACK.bays * RACK.bay + 0.35]) k.box(F.paint, x, 0.22, z, 1.5, 0.4, 0.12);      // end-of-aisle guards
    for (let b = 0; b < RACK.bays; b++) for (let l = 0; l < RACK.levels; l++) {
      const z = RACK.z0 + (b + 0.5) * RACK.bay, y = 0.25 + l * RACK.level;
      for (const dx of [-RACK.depth / 2, RACK.depth / 2]) k.box(F.orange, x + dx, y, z, 0.07, 0.12, RACK.bay - 0.09);
      const n = b * 7 + l * 3 + Math.round(x);
      if (n % 5 !== 0) load(k, x, y + 0.06, z, (b * 37 + l * 11) % 7);                       // ~80 % occupied, deterministic
    }
  }
  return k.pieces;
}
/** Euro pallet seen from the aisle (1.2 m deep) with taped cartons. */
function load(k: Kit, x: number, y: number, z: number, v: number) {
  for (const dz of [-0.35, 0, 0.35]) k.box(F.wood, x, y + 0.055, z + dz, 1.2, 0.09, 0.1);
  k.box(F.wood, x, y + 0.13, z, 1.2, 0.022, 0.8);
  const h = [0.3, 0.36, 0.42][v % 3], layers = v % 3 === 2 ? 2 : 3 - (v === 5 ? 1 : 0);
  for (let j = 0; j < layers; j++) for (const s of [-1, 1]) for (const t of [-1, 1]) {
    if (j === layers - 1 && v % 4 === 1 && s === t) continue;                               // some loads are broken into
    const cy = y + 0.145 + h * (j + 0.5), f = (j + s + v) % 2 ? F.cartonA : F.cartonB;
    k.box(f, x + s * 0.285, cy, z + t * 0.19, 0.56, h - 0.012, 0.37);
    k.box(F.tape, x + s * 0.285, cy, z + t * 0.19, 0.562, h - 0.01, 0.05);
  }
}

// guard fences: runs of [x0, z0, x1, z1]
export const FENCES: [number, number, number, number][] = [
  [10.6, -3.8, 17.4, -3.8], [10.6, 3.8, 17.4, 3.8], [10.6, -3.8, 10.6, -0.8], [10.6, 0.8, 10.6, 3.8], [17.4, -3.8, 17.4, -0.8], [17.4, 0.8, 17.4, 3.8],
  // palletizing cell: AGV gates between x 26.2 and 28.2 (front and back), conveyor opening at x 20.8
  [20.8, -4.6, 26.2, -4.6], [28.2, -4.6, 28.2, 2.2], [20.8, 2.2, 26.2, 2.2], [20.8, -4.6, 20.8, -0.8], [20.8, 0.8, 20.8, 2.2],
];
/** Posts and panel frames are solid; the welded mesh itself is a see-through texture (`wire`), which turns into an even
 *  veil far away where real wires would flicker. UVs in metres. */
function fences(k: Kit) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], nor: number[] = [];
  for (const [ax, az, bx, bz] of FENCES) {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 1.4)), ux = (bx - ax) / len, uz = (bz - az) / len, yaw = Math.atan2(-uz, ux);
    for (let i = 0; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
      k.box(F.paint, x, 1.1, z, 0.06, 2.2, 0.06); k.box(F.iron, x, 0.006, z, 0.14, 0.012, 0.14);
    }
    for (let i = 0; i < n; i++) {
      const w = len / n - 0.08, cx = ax + ((bx - ax) * (i + 0.5)) / n, cz = az + ((bz - az) * (i + 0.5)) / n, y0 = 0.1, h = 1.95;
      for (const y of [y0, y0 + h / 2, y0 + h]) k.box(F.iron, cx, y, cz, w, 0.025, 0.025, [0, yaw, 0]);
      for (const s of [-1, 1]) k.box(F.iron, cx + (ux * s * w) / 2, y0 + h / 2, cz + (uz * s * w) / 2, 0.025, h, 0.025, [0, yaw, 0]);
      const v = pos.length / 3;
      for (const [s, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(cx + (ux * s * w) / 2, y0 + y * h, cz + (uz * s * w) / 2); uv.push((s * w) / 2, y * h); nor.push(-uz, 0, ux); }
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere();
  return g;
}

function catwalk(k: Kit) {
  const a = -12, b = 8, z = -6.2, y = 3.6, hw = 0.68;
  k.box(F.deck, (a + b) / 2, y, z, b - a, 0.05, 1.36);
  for (const s of [-1, 1]) {
    k.box(F.iron, (a + b) / 2, y - 0.06, z + s * hw, b - a, 0.2, 0.06);                      // stringers
    for (const h of [0.55, 1.05]) k.bar(F.paint, [a, y + h, z + s * hw], [b, y + h, z + s * hw], 0.022);
    for (let x = a; x <= b + 0.01; x += 2) k.bar(F.paint, [x, y, z + s * hw], [x, y + 1.05, z + s * hw], 0.022);
    for (let x = a; x <= b + 0.01; x += 4) { k.box(F.iron, x, y / 2, z + s * 0.65, 0.12, y, 0.12); k.box(F.iron, x, 0.01, z + s * 0.65, 0.26, 0.02, 0.26); }
  }
  for (let x = a + 1; x < b; x += 2) k.box(F.iron, x, y - 0.06, z, 0.06, 0.1, 1.3);
  k.box(F.paint, a, y + 1.05, z, 0.04, 0.04, 1.36); k.box(F.paint, a, y + 0.55, z, 0.04, 0.04, 1.36);
  // stairs down on the right: treads between two stringers, handrails
  const run = 3.4, n = 17, ang = Math.atan2(y, run);
  for (let i = 1; i < n; i++) k.box(F.deck, b + (i / n) * run, y - (i / n) * y, z, 0.26, 0.03, 1.0);
  for (const s of [-1, 1]) {
    const zz = z + s * 0.53;
    k.box(F.iron, b + run / 2, y / 2, zz, Math.hypot(run, y), 0.18, 0.04, [0, 0, -ang]);
    k.bar(F.paint, [b, y + 1.05, zz], [b + run, 1.05, zz], 0.022); k.bar(F.paint, [b + run, 0, zz], [b + run, 1.05, zz], 0.022); k.bar(F.paint, [b + run / 2, y / 2, zz], [b + run / 2, y / 2 + 1.05, zz], 0.022);
  }
}

function plant() {
  const k = new Kit();
  catwalk(k);
  const wire = fences(k);
  for (const x of [-18.5, -9.6, 0.6, 9.4, 19.2]) for (const z of [4.45, 6.75]) bollard(k, x, z);     // walkway crossings
  return { pieces: k.pieces, wire };
}

/** Seen from inside the hall only: roof steel, luminaires, front columns, front and right facades. */
function inside() {
  const k = new Kit(false);
  for (const x of COLUMNS) {
    column(k, x, z1 - 0.3, H, false);
    k.box(F.iron, x, H - 0.2, CZ, 0.2, 0.24, D); k.box(F.steel, x, H - 1.45, CZ, 0.14, 0.14, D - 0.6);       // truss chords and webs
    for (let i = 0; i < 16; i++) { const a = z0 + 0.6 + i * 1.94, s = i % 2; k.bar(F.steel, [x, H - (s ? 0.3 : 1.45), a], [x, H - (s ? 1.45 : 0.3), a + 1.94], 0.04, 6); }
  }
  for (const z of [-12, -8, -4, 0, 4, 8, 12]) k.box(F.iron, CX, H - 0.02, z, W, 0.16, 0.12);           // purlins
  k.box(F.clad, CX, H + 0.12, CZ, W, 0.08, D);
  for (const z of [-10.5, -3.5, 3.5, 10.5]) for (let x = x0 + 5; x < x1; x += 5) {                        // LED luminaires
    k.box(F.iron, x, H - 1.72, z, 3.2, 0.1, 0.34); k.box(F.lamp, x, H - 1.785, z, 3.1, 0.03, 0.26);
    for (const dx of [-1.3, 1.3]) k.bar(F.steel, [x + dx, H - 1.7, z], [x + dx, H - 0.4, z], 0.01, 6);
  }
  k.bar(F.steel, [x0, H - 2.2, -13], [x1, H - 2.2, -13], 0.3, 18);                                    // spiral duct
  // front and right facades: plinth, cladding, window band
  k.box(F.clad, CX, H / 2, z1 + 0.1, W, H, 0.12); k.box(F.plinth, CX, 0.55, z1, W, 1.1, 0.12);
  k.box(F.clad, x1 + 0.1, H / 2, CZ, 0.12, H, D); k.box(F.plinth, x1, 0.55, CZ, 0.12, 1.1, D);
  for (let x = x0 + 1.35; x < x1; x += 1.825) k.box(F.window, x, 5.2, z1 - 0.02, 1.6, 3.2, 0.05);
  for (let z = z0 + 1.35; z < z1; z += 1.825) k.box(F.window, x1 - 0.02, 5.2, z, 0.05, 3.2, 1.6);
  return k.pieces;
}

/** Walkway between the line and the front AGV lane: centre z and width. */
export const WALKWAY = { x0: -33, x1: 29, z: 5.6, w: 1.9 };
/** Pedestrian crossings of the front AGV lane (x). */
const ZEBRA = [-18.5, 0.6, 19.2];
/** Station signs on the rear columns, "code|name", read left to right along the line. */
export const SIGNS: [number, string][] = [[ST.dispenser, "01|Infeed"], [ST.vision, "02|Inspection"], [ST.cnc, "03|Machining"], [ST.press, "04|Assembly press"], [ST.welding, "05|Welding"], [ST.palletizer, "06|Packaging"]];
function marks() {
  const k = new Kit(false), w = WALKWAY;
  for (const s of [-1, 1]) k.mark(F.lane, (w.x0 + w.x1) / 2, w.z + (s * w.w) / 2, w.x1 - w.x0, 0.1, 0, 1);
  k.mark(F.lane, (w.x0 + w.x1) / 2, -4.2, w.x1 - w.x0, 0.1, 0, 1);
  for (let x = w.x0 + 5; x < w.x1; x += 9) {                                                    // walking direction arrows
    k.mark(F.white, x, w.z, 1.1, 0.11, 0, 1);
    for (const s of [-1, 1]) k.mark(F.white, x + 0.38, w.z + s * 0.155, 0.5, 0.11, s * 0.72, 2);
  }
  for (const m of [ST.dispenser, ST.vision, ST.cnc, ST.press]) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {   // machine bay corners
    const x = m + sx * 2.35, z = sz * 2.75;
    k.mark(F.white, x, z, 0.08, 0.7); k.mark(F.white, x - sx * 0.31, z + sz * 0.31, 0.7, 0.08, 0, 1);
  }
  for (const x of ZEBRA) for (let i = 0; i < 5; i++) k.mark(F.white, x - 1.2 + i * 0.6, 9, 0.32, 2.7, 0, 2);       // pedestrian crossings
  // AGV loop: dashed guide line, lane edges on the long straights
  AGV_PATH.forEach(([ax, az], i) => {
    const [bx, bz] = AGV_PATH[(i + 1) % AGV_PATH.length], len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax);
    for (let s = 0.3; s < len; s += 1) k.mark(F.guide, ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len, Math.min(0.6, len - s + 0.3), 0.07, yaw, 1);
  });
  for (const s of [-1, 1]) { k.mark(F.white, -5, 9 + s * 0.95, 50, 0.06); k.mark(F.white, -1, -9 + s * 0.95, 38, 0.06); k.mark(F.white, -36 + s * 0.95, 0, 0.06, 17); }
  for (let x = x0 + 5; x < x1; x += 5) k.mark(F.joint, x, CZ, 0.02, D); for (let z = z0 + 4; z < z1; z += 4) k.mark(F.joint, CX, z, W, 0.02);      // saw cuts
  // drain channel and anchor plates where the hall is cut open towards the viewer
  k.box(F.iron, CX, 0.003, z1 + 0.15, W + 0.6, 0.012, 0.3); k.box(F.iron, x1 + 0.15, 0.003, CZ, 0.3, 0.012, D);
  for (const x of COLUMNS) plate(k, x, z1 - 0.3);
  return k.pieces;
}

// hazard-striped keep-out borders [cx, cz, w, d] around the press, welding cell and palletizer
const HAZARD: [number, number, number, number][] = [[ST.press, 0, 4.7, 5.6], [ST.welding, 0, 7.4, 8.2], [24.5, -1.2, 7.8, 7.4]];
/** All borders in one mesh, stripe pitch 0.6 m whatever the length. */
function hazards() {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], b = 0.16;
  const strip = (x: number, z: number, len: number, along: "x" | "z") => {
    const v = pos.length / 3, hx = along === "x" ? len / 2 : b / 2, hz = along === "x" ? b / 2 : len / 2;
    for (const [sx, sz] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { pos.push(x + sx * hx, 0.014, z + sz * hz); uv.push(((along === "x" ? sx * hx : sz * hz)) / 0.6, (along === "x" ? sz : sx) * 0.5 + 0.5); }
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
  };
  for (const [cx, cz, w, d] of HAZARD) { for (const s of [-1, 1]) { strip(cx, cz + (s * d) / 2, w + b, "x"); strip(cx + (s * w) / 2, cz, d - b, "z"); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); g.computeBoundingSphere();
  return g;
}

export function buildHall() {
  const { pieces, wire } = plant();
  return { back: back(), left: left(), racks: racks(), plant: pieces, wire, inside: inside(), marks: marks(), hazards: hazards() };
}
