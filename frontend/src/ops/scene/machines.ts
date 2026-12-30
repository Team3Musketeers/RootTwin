// The machines behind the drives and the hall around them, as painted pieces merged into one draw call each. Every kind of a
// plant pack has a model built here, so a plant that was connected a minute ago looks like a plant. Three kinds have a real
// model (real.ts), which takes the place of the one built here on computers that can draw it.
import * as THREE from "three";
import { geometryFor } from "../../scene3d/cad";
import { mergePieces, trs, type Finish, type Piece } from "../../scene3d/merge";
import type { MachineKind } from "../pack";

type P3 = readonly [number, number, number];
const F = {
  sheet: { color: "#c3c9cf", rough: 0.42, metal: 0.14, relief: 0.2, grime: true },
  grey: { color: "#78828e", rough: 0.46, metal: 0.25, relief: 0.3, grime: true },
  dark: { color: "#343a43", rough: 0.52, metal: 0.3, relief: 0.35, grime: true },
  black: { color: "#1c2026", rough: 0.6, metal: 0.1, relief: 0.2 },
  cast: { color: "#5a626c", rough: 0.58, metal: 0.4, relief: 0.8, grime: true },
  steel: { color: "#a4abb4", rough: 0.32, metal: 0.92, relief: 0.1 },
  inox: { color: "#b9c0c7", rough: 0.3, metal: 0.85, relief: 0.08 },
  chrome: { color: "#e4e8ed", rough: 0.1, metal: 1 },
  blue: { color: "#2b5c95", rough: 0.4, metal: 0.14, relief: 0.3, grime: true },
  yellow: { color: "#d99f12", rough: 0.42, metal: 0.08, relief: 0.25, grime: true },
  arm: { color: "#e0670f", rough: 0.38, metal: 0.08, relief: 0.3, grime: true },
  glass: { color: "#1b2836", rough: 0.08, metal: 0.3 },
  brass: { color: "#b8924a", rough: 0.35, metal: 0.9 },
  belt: { color: "#1c1f24", rough: 0.85, metal: 0 },
  wood: { color: "#a07a4b", rough: 0.88, metal: 0, relief: 0.8 },
  carton: { color: "#a98d6a", rough: 0.9, metal: 0, relief: 0.2 },
  bottle: { color: "#8fb8b0", rough: 0.16, metal: 0.05 },
  screen: { color: "#5f9fd8", rough: 0.3, metal: 0, glow: 0.7 },
  work: { color: "#dfeaf2", rough: 0.4, metal: 0, glow: 0.35 },
  // the hall
  wall: { color: "#394049", rough: 0.75, metal: 0.08, relief: 0.1 },
  rib: { color: "#414952", rough: 0.7, metal: 0.1 },
  plinth: { color: "#454b52", rough: 0.88, metal: 0, relief: 0.6 },
  iron: { color: "#2f3943", rough: 0.55, metal: 0.25, relief: 0.2 },
  pane: { color: "#4f626f", rough: 0.4, metal: 0, glow: 0.1 },
  lamp: { color: "#e6edf5", rough: 0.4, metal: 0, glow: 1 },
  lane: { color: "#6e5a24", rough: 0.8, metal: 0 },
  walk: { color: "#26332f", rough: 0.85, metal: 0 },
  joint: { color: "#15191d", rough: 0.95, metal: 0 },
  exit: { color: "#1fae66", rough: 0.4, metal: 0, glow: 0.8 },
  red: { color: "#7d3529", rough: 0.5, metal: 0.15 },
} satisfies Record<string, Finish>;

const up = new THREE.Vector3(0, 1, 0), BOX = new THREE.BoxGeometry(), rods = new Map<number, THREE.CylinderGeometry>();
const rod = (sides: number) => { let g = rods.get(sides); if (!g) rods.set(sides, (g = new THREE.CylinderGeometry(1, 1, 1, sides))); return g; };
/** Collects pieces. `box` has rounded edges and is for what one sees from near, `slab` is a plain one. */
export class Kit {
  readonly pieces: Piece[] = [];
  constructor(private at: THREE.Matrix4 = new THREE.Matrix4()) {}
  add(geometry: THREE.BufferGeometry, finish: Finish, matrix: THREE.Matrix4) { this.pieces.push({ id: String(this.pieces.length), geometry, finish, matrix: this.at.clone().multiply(matrix) }); return this; }
  box(f: Finish, x: number, y: number, z: number, w: number, h: number, d: number, r = 0.02, rot?: P3) { return this.add(geometryFor({ kind: "rbox", size: [w, h, d], r: Math.min(r, w / 2.1, h / 2.1, d / 2.1) }), f, trs([x, y, z], rot)); }
  slab(f: Finish, x: number, y: number, z: number, w: number, h: number, d: number, rot?: P3) { return this.add(BOX, f, trs([x, y, z], rot, [w, h, d])); }
  /** Round bar from a to b. */
  bar(f: Finish, a: P3, b: P3, r: number, sides = 14) {
    const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), l = d.length();
    return this.add(rod(sides), f, new THREE.Matrix4().compose(p.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(up, d.normalize()), new THREE.Vector3(r, l, r)));
  }
  /** Pipe through several points, with a ball in every corner. */
  pipe(f: Finish, pts: P3[], r: number) { for (let i = 1; i < pts.length; i++) this.bar(f, pts[i - 1], pts[i], r, 16); for (let i = 1; i < pts.length - 1; i++) this.add(BALL, f, trs(pts[i], undefined, [r, r, r])); return this; }
  flange(f: Finish, at: P3, axis: "x" | "y", r: number) { const h = 0.02; return this.bar(f, axis === "x" ? [at[0] - h, at[1], at[2]] : [at[0], at[1] - h, at[2]], axis === "x" ? [at[0] + h, at[1], at[2]] : [at[0], at[1] + h, at[2]], r, 20); }
  turned(f: Finish, profile: [number, number][], x: number, y: number, z: number, seg = 32) { return this.add(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg), f, trs([x, y, z])); }
}
const BALL = new THREE.SphereGeometry(1, 16, 12);

/** Operator panel on an arm: the same on every machine, as from one supplier. */
function panel(k: Kit, x: number, z: number) {
  k.bar(F.grey, [x, 0.1, z], [x, 1.12, z], 0.035); k.box(F.dark, x, 0.05, z, 0.3, 0.1, 0.3); k.box(F.dark, x, 1.32, z + 0.02, 0.42, 0.4, 0.09, 0.02, [-0.16, 0, 0]);
  k.slab(F.screen, x, 1.36, z + 0.071, 0.34, 0.2, 0.012, [-0.16, 0, 0]);
  for (let i = 0; i < 4; i++) k.bar(i === 3 ? F.red : F.grey, [x - 0.12 + i * 0.08, 1.19, z + 0.08], [x - 0.12 + i * 0.08, 1.195, z + 0.115], 0.018, 10);
}
/** Mast of the signal lamp; the lamp itself shows the state and is drawn by the line. */
export const MAST = 0.34;
export const mast = (k: Kit, x: number, y: number, z: number) => { k.bar(F.steel, [x, y, z], [x, y + MAST, z], 0.016); k.bar(F.black, [x, y, z], [x, y + 0.03, z], 0.045); };
/** Guard fence behind and beside a cell, open at the front. */
function fence(k: Kit, w: number, back: number, front: number, h = 1.9) {
  const run = (a: P3, b: P3) => {
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(len / 1.1)), at = (i: number): P3 => [a[0] + ((b[0] - a[0]) * i) / n, 0, a[2] + ((b[2] - a[2]) * i) / n];
    for (let i = 0; i <= n; i++) { const p = at(i); k.slab(F.yellow, p[0], h / 2, p[2], 0.05, h, 0.05); }
    for (let i = 0; i < n; i++) { const p = at(i), q = at(i + 1); for (const y of [0.14, h * 0.5, h - 0.04]) k.bar(F.iron, [p[0], y, p[2]], [q[0], y, q[2]], 0.011, 6); for (let j = 1; j < 8; j++) { const s = j / 8, x = p[0] + (q[0] - p[0]) * s, z = p[2] + (q[2] - p[2]) * s; k.bar(F.iron, [x, 0.14, z], [x, h - 0.04, z], 0.004, 4); } }
  };
  run([-w, 0, back], [w, 0, back]); for (const s of [-1, 1]) run([s * w, 0, back], [s * w, 0, front]);
}

/** What moves on a machine: a part that goes up and down, or turns around an upright axis. */
export interface Mover { pieces: Piece[]; at: P3; how: "ram" | "turn" | "swing"; by: number; pace: number }
export interface Built { still: Piece[]; movers: Mover[]; lamp: P3; tunnel: number }        // tunnel: products are out of sight this far on both sides of the middle

const BUILD: Record<MachineKind, () => Built> = {
  mill: () => {                                                            // enclosed machining centre
    const k = new Kit();
    k.box(F.dark, 0, 0.09, 0, 2.5, 0.18, 1.7).box(F.sheet, 0, 1.18, -0.05, 2.44, 2.0, 1.56, 0.05).box(F.grey, 0, 2.24, -0.1, 1.5, 0.16, 1.2, 0.04);
    k.box(F.dark, -0.28, 1.26, 0.735, 1.56, 1.36, 0.05, 0.02);                                      // opening with its two sliding doors
    for (const s of [-1, 1]) { const x = -0.28 + s * 0.385; k.box(F.sheet, x, 1.26, 0.775, 0.74, 1.3, 0.05, 0.02).slab(F.glass, x, 1.4, 0.804, 0.56, 0.78, 0.012).box(F.steel, x - s * 0.29, 1.2, 0.83, 0.03, 0.42, 0.04, 0.012); }
    k.slab(F.work, -0.28, 1.755, 0.812, 1.2, 0.02, 0.008);
    k.box(F.grey, 0.88, 1.3, 0.74, 0.58, 1.5, 0.12, 0.03).box(F.black, 0.88, 1.58, 0.81, 0.46, 0.4, 0.04).slab(F.screen, 0.88, 1.6, 0.834, 0.38, 0.27, 0.01);
    for (let i = 0; i < 12; i++) k.slab(F.dark, 0.74 + (i % 4) * 0.09, 1.28 - Math.floor(i / 4) * 0.08, 0.806, 0.06, 0.05, 0.012);
    k.bar(F.red, [0.88, 0.95, 0.8], [0.88, 0.95, 0.85], 0.035);
    for (const s of [-1, 1]) k.box(F.black, s * 1.23, 1.12, 0, 0.03, 0.5, 0.62);                      // product tunnel
    k.box(F.blue, 0, 0.36, 0.755, 2.3, 0.14, 0.02, 0.008);
    k.box(F.grey, -0.55, 2.42, -0.35, 0.5, 0.24, 0.5, 0.04).bar(F.dark, [-0.55, 2.52, -0.35], [-0.55, 2.62, -0.35], 0.16);                  // mist extraction
    k.box(F.dark, -1.42, 0.62, -0.35, 0.42, 0.34, 0.6).box(F.dark, -1.68, 1.02, -0.35, 0.26, 0.9, 0.56, 0.02, [0, 0, 0.45]).box(F.blue, -1.98, 0.42, -0.35, 0.5, 0.6, 0.62, 0.03);       // chips out
    for (let i = 0; i < 6; i++) k.slab(F.black, 0.35 + i * 0.1, 2.0, 0.735, 0.05, 0.1, 0.01);
    mast(k, 0.95, 2.18, 0.3);
    return { still: k.pieces, movers: [], lamp: [0.95, 2.18 + MAST, 0.3], tunnel: 1.15 };
  },
  press: () => {                                                           // four-column press
    const k = new Kit(), r = new Kit();
    k.box(F.dark, 0, 0.07, 0, 2.5, 0.14, 1.5).box(F.cast, 0, 0.45, 0, 2.0, 0.66, 1.15, 0.04).box(F.steel, 0, 0.82, 0, 1.5, 0.08, 0.86, 0.01);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { k.bar(F.chrome, [sx * 0.83, 0.78, sz * 0.44], [sx * 0.83, 2.3, sz * 0.44], 0.075, 24); k.bar(F.dark, [sx * 0.83, 0.78, sz * 0.44], [sx * 0.83, 0.9, sz * 0.44], 0.13, 6); k.bar(F.dark, [sx * 0.83, 2.8, sz * 0.44], [sx * 0.83, 2.9, sz * 0.44], 0.13, 6); }
    k.box(F.sheet, 0, 2.52, 0, 2.06, 0.56, 1.2, 0.05).box(F.blue, 0, 2.52, 0.602, 1.5, 0.16, 0.02, 0.008);
    k.turned(F.grey, [[0, 0], [0.3, 0], [0.3, 0.5], [0.24, 0.56], [0, 0.56]], 0, 2.78, 0).bar(F.steel, [0, 2.8, 0], [0, 2.86, 0], 0.36, 24);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.bar(F.dark, [Math.cos(a) * 0.32, 2.84, Math.sin(a) * 0.32], [Math.cos(a) * 0.32, 2.9, Math.sin(a) * 0.32], 0.022, 6); }
    k.pipe(F.steel, [[0.24, 3.1, -0.1], [0.62, 3.1, -0.1], [0.62, 3.0, -0.72], [0.62, 0.9, -0.78]], 0.028).pipe(F.black, [[0.24, 3.0, 0.05], [0.72, 3.0, 0.05], [0.72, 2.9, -0.7], [0.72, 0.9, -0.78]], 0.022);
    k.box(F.blue, 0.75, 0.5, -0.92, 0.95, 0.75, 0.5, 0.03).bar(F.grey, [0.55, 0.9, -0.92], [0.55, 1.28, -0.92], 0.14, 20);                 // hydraulic unit
    for (const s of [-1, 1]) { k.box(F.yellow, s * 1.12, 1.36, 0.6, 0.07, 1.1, 0.07, 0.01).slab(F.black, s * 1.12, 1.36, 0.638, 0.03, 1.0, 0.01); for (const z of [-0.5, 0.5]) k.slab(F.yellow, s * 1.1, 1.05, z, 0.05, 2.1, 0.05); k.slab(F.glass, s * 1.1, 1.72, 0, 0.012, 0.75, 0.95); }        // light curtain, side guards
    panel(k, 1.42, 0.45); mast(k, -0.85, 2.8, 0.3);
    r.box(F.cast, 0, 0, 0, 1.36, 0.3, 0.8, 0.03).box(F.steel, 0, -0.2, 0, 1.0, 0.1, 0.6, 0.01).bar(F.chrome, [0, 0.12, 0], [0, 0.98, 0], 0.13, 28);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) r.bar(F.steel, [sx * 0.62, -0.13, sz * 0.32], [sx * 0.62, 0.2, sz * 0.32], 0.05);
    for (const s of [-1, 1]) for (const z of [-0.44, 0.44]) r.box(F.cast, s * 0.76, 0, z, 0.3, 0.26, 0.26, 0.03);
    return { still: k.pieces, movers: [{ pieces: r.pieces, at: [0, 1.98, 0], how: "ram", by: -0.36, pace: 1.1 }], lamp: [-0.85, 2.8 + MAST, 0.3], tunnel: 0 };
  },
  carousel: () => {                                                        // rotary machine for bottles
    const k = new Kit(), t = new Kit();
    k.box(F.inox, 0, 0.42, 0, 2.3, 0.6, 1.9, 0.05); for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar(F.steel, [sx * 1.0, 0, sz * 0.8], [sx * 1.0, 0.14, sz * 0.8], 0.05);
    k.turned(F.steel, [[0, 0], [0.98, 0], [0.98, 0.1], [0.9, 0.14], [0, 0.14]], 0, 0.72, 0, 40);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(F.inox, sx * 1.12, 1.62, sz * 0.92, 0.07, 1.85, 0.07, 0.012);
    k.box(F.inox, 0, 2.56, 0, 2.34, 0.1, 1.94, 0.03); for (const sz of [-1, 1]) k.slab(F.inox, 0, 1.02, sz * 0.92, 2.2, 0.04, 0.03); for (const sx of [-1, 1]) k.slab(F.inox, sx * 1.12, 1.02, 0, 0.03, 0.04, 1.8);
    k.box(F.grey, 0.35, 2.74, -0.3, 0.9, 0.26, 0.8, 0.04).pipe(F.inox, [[-0.45, 2.58, -0.4], [-0.45, 2.95, -0.4], [-0.45, 2.95, -1.2], [-0.45, 0.3, -1.2]], 0.045);
    for (const s of [-1, 1]) k.turned(F.blue, [[0, 0], [0.26, 0], [0.26, 0.05], [0, 0.05]], s * 0.92, 0.88, 0.62, 20);                    // star wheels in and out
    panel(k, 1.4, 0.75); mast(k, -0.95, 2.6, 0.7);
    t.turned(F.steel, [[0, 0], [0.84, 0], [0.84, 0.04], [0, 0.04]], 0, 0, 0, 40).bar(F.inox, [0, 0, 0], [0, 1.5, 0], 0.2, 24).turned(F.inox, [[0.5, 0], [0.86, 0], [0.88, 0.05], [0.88, 0.17], [0.84, 0.21], [0.5, 0.21], [0.5, 0]], 0, 0.86, 0, 40);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; t.bar(F.inox, [Math.cos(a) * 0.18, 0.97, Math.sin(a) * 0.18], [Math.cos(a) * 0.54, 0.97, Math.sin(a) * 0.54], 0.03); }
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2, x = Math.cos(a) * 0.74, z = Math.sin(a) * 0.74;
      t.add(BOTTLE, F.bottle, trs([x, 0.04, z])); t.bar(F.chrome, [x, 0.6, z], [x, 0.88, z], 0.018, 8); t.bar(F.black, [x, 0.52, z], [x, 0.6, z], 0.03, 10);
    }
    return { still: k.pieces, movers: [{ pieces: t.pieces, at: [0, 0.87, 0], how: "turn", by: 1, pace: 0.7 }], lamp: [-0.95, 2.6 + MAST, 0.7], tunnel: 1.1 };
  },
  conveyor: () => {                                                        // drive section with an inspection arch
    const k = new Kit();
    for (const z of [-0.36, 0.36]) k.box(F.grey, 0, 0.9, z, 2.7, 0.2, 0.05, 0.015).slab(F.steel, 0, 1.12, z, 2.7, 0.03, 0.02);
    k.slab(F.belt, 0, 0.945, 0, 2.6, 0.02, 0.62); for (let x = -1.2; x <= 1.21; x += 0.24) k.bar(F.steel, [x, 0.9, -0.33], [x, 0.9, 0.33], 0.035, 12);
    for (const x of [-1.15, 0, 1.15]) for (const z of [-0.36, 0.36]) { k.slab(F.dark, x, 0.42, z, 0.07, 0.84, 0.07); k.slab(F.dark, x, 0.02, z, 0.16, 0.03, 0.16); } for (const x of [-1.15, 1.15]) k.slab(F.dark, x, 0.3, 0, 0.05, 0.05, 0.7);
    for (const x of [-0.6, -0.1, 0.6]) for (const z of [-0.36, 0.36]) k.slab(F.steel, x * 1.6, 1.02, z, 0.025, 0.2, 0.02);
    for (const z of [-0.52, 0.52]) k.box(F.sheet, 0.25, 0.98, z, 0.62, 1.66, 0.16, 0.03); k.box(F.sheet, 0.25, 1.9, 0, 0.62, 0.34, 1.2, 0.04).box(F.blue, 0.25, 1.9, 0.602, 0.5, 0.1, 0.015, 0.006);
    k.slab(F.work, 0.25, 1.725, 0, 0.4, 0.015, 0.6); k.box(F.black, 0.25, 1.4, 0.602, 0.34, 0.24, 0.03).slab(F.screen, 0.25, 1.41, 0.62, 0.28, 0.17, 0.008);
    k.box(F.yellow, -1.0, 0.62, 0.45, 0.5, 0.34, 0.12, 0.03); mast(k, 0.25, 2.06, -0.3);
    return { still: k.pieces, movers: [], lamp: [0.25, 2.06 + MAST, -0.3], tunnel: 0 };
  },
  tank: () => {                                                            // two vessels with their pipework
    const k = new Kit(), z = -0.72;
    for (const x of [-0.66, 0.66]) {
      k.turned(F.inox, [[0, 0], [0.16, 0.02], [0.4, 0.12], [0.52, 0.28], [0.52, 1.72], [0.4, 1.9], [0.16, 2.0], [0, 2.02]], x, 0.55, z, 40);
      for (const y of [0.86, 1.52, 2.2]) k.turned(F.steel, [[0.52, 0], [0.535, 0.005], [0.535, 0.045], [0.52, 0.05]], x, y, z, 40);
      for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; k.bar(F.dark, [x + Math.cos(a) * 0.46, 0, z + Math.sin(a) * 0.46], [x + Math.cos(a) * 0.46, 0.95, z + Math.sin(a) * 0.46], 0.04); }
      k.bar(F.steel, [x, 1.3, z + 0.48], [x, 1.3, z + 0.58], 0.2, 28).bar(F.dark, [x, 1.3, z + 0.58], [x, 1.3, z + 0.61], 0.05);                                    // manhole
      k.bar(F.steel, [x + 0.3, 0.95, z + 0.47], [x + 0.3, 1.95, z + 0.47], 0.014, 8).slab(F.screen, x + 0.3, 1.36, z + 0.47, 0.02, 0.5, 0.034);                                    // level gauge
      k.pipe(F.steel, [[x, 0.57, z], [x, 0.3, z], [0, 0.3, z]], 0.06).flange(F.steel, [x, 0.42, z], "y", 0.1); k.pipe(F.blue, [[x, 2.5, z], [x, 2.8, z], [0, 2.8, z]], 0.05).flange(F.blue, [x, 2.62, z], "y", 0.09);
    }
    k.pipe(F.blue, [[0, 2.8, z], [0, 2.8, z - 0.6], [0, 0.3, z - 0.6]], 0.05).pipe(F.steel, [[0, 0.3, z], [0, 0.3, 0.32], [1.5, 0.3, 0.32]], 0.06).bar(F.blue, [0.75, 0.3, 0.32], [0.75, 0.52, 0.32], 0.03).bar(F.blue, [0.75, 0.52, 0.32], [0.75, 0.54, 0.32], 0.12, 20).flange(F.steel, [0.62, 0.3, 0.32], "x", 0.1).flange(F.steel, [0.88, 0.3, 0.32], "x", 0.1);
    k.slab(F.dark, 0, 2.38, z + 0.05, 0.34, 0.04, 0.9); for (const s of [-1, 1]) k.bar(F.yellow, [s * 0.13, 0, z + 0.6], [s * 0.13, 3.0, z + 0.6], 0.018); for (let y = 0.25; y < 2.9; y += 0.28) k.bar(F.yellow, [-0.13, y, z + 0.6], [0.13, y, z + 0.6], 0.012, 8);        // ladder
    k.box(F.sheet, 1.42, 0.9, z + 0.3, 0.42, 1.5, 0.3, 0.02).slab(F.screen, 1.42, 1.3, z + 0.456, 0.2, 0.13, 0.008); mast(k, 1.42, 1.65, z + 0.3);
    return { still: k.pieces, movers: [], lamp: [1.42, 1.65 + MAST, z + 0.3], tunnel: 0 };
  },
  pumpset: () => {                                                         // headers, valves and the panel of a pump room
    const k = new Kit(), z = -0.62;
    for (const [y, f] of [[0.55, F.steel], [1.85, F.blue]] as const) { k.bar(f, [-1.85, y, z], [1.85, y, z], 0.17, 28); for (const x of [-1.85, -0.6, 0.6, 1.85]) k.flange(f, [x, y, z], "x", 0.26); for (const x of [-1.4, 1.4]) { k.slab(F.dark, x, y / 2 - 0.08, z, 0.1, y - 0.16, 0.1); k.slab(F.dark, x, 0.02, z, 0.3, 0.04, 0.3); k.slab(F.dark, x, y - 0.17, z, 0.3, 0.04, 0.24); } }
    for (const x of [-1.05, 0, 1.05]) {
      k.pipe(F.blue, [[x, 1.85, z], [x, 1.2, z], [x, 1.2, z + 0.62], [x, 0.75, z + 0.62]], 0.1).flange(F.blue, [x, 1.62, z], "y", 0.17).flange(F.blue, [x, 1.32, z], "y", 0.17);
      k.box(F.cast, x, 1.47, z, 0.26, 0.2, 0.26, 0.04).bar(F.steel, [x, 1.47, z + 0.12], [x, 1.47, z + 0.34], 0.025); k.add(WHEEL, F.red, trs([x, 1.47, z + 0.34]));                 // valve with its hand wheel
      k.bar(F.steel, [x + 0.2, 1.93, z], [x + 0.2, 2.1, z], 0.012, 8).bar(F.sheet, [x + 0.2, 2.16, z - 0.02], [x + 0.2, 2.16, z + 0.03], 0.075, 20);                                    // pressure gauge
      k.pipe(F.steel, [[x, 0.55, z], [x, 0.55, z + 0.62]], 0.1);
    }
    k.box(F.sheet, 2.05, 1.05, z - 0.25, 0.5, 1.9, 0.45, 0.02).slab(F.screen, 2.05, 1.55, z - 0.02, 0.28, 0.18, 0.008); mast(k, 2.05, 2.0, z - 0.25);
    return { still: k.pieces, movers: [], lamp: [2.05, 2.0 + MAST, z - 0.25], tunnel: 0 };
  },
  robot: () => {                                                           // six-axis arm in its cell
    const k = new Kit(), a = new Kit(), z = -0.78;
    k.box(F.dark, 0, 0.1, z, 0.8, 0.2, 0.8); fence(k, 1.62, -1.55, 0.05);
    k.box(F.sheet, -1.25, 0.75, -1.2, 0.5, 1.4, 0.45, 0.02).slab(F.screen, -1.25, 1.2, -0.97, 0.22, 0.14, 0.008).pipe(F.black, [[-1.0, 0.12, -1.1], [-0.3, 0.12, z]], 0.035);
    for (const s of [-1, 1]) k.box(F.yellow, s * 0.42, 0.99, 0.42, 0.12, 0.16, 0.12, 0.02);
    mast(k, -1.25, 1.45, -1.2);
    a.turned(F.dark, [[0, 0], [0.36, 0], [0.34, 0.1], [0.26, 0.16], [0, 0.16]], 0, 0, 0).box(F.arm, 0.03, 0.34, 0, 0.42, 0.4, 0.42, 0.08).bar(F.arm, [0.12, 0.48, -0.24], [0.12, 0.48, 0.24], 0.17, 28).bar(F.dark, [0.12, 0.48, 0.24], [0.12, 0.48, 0.42], 0.1, 20);
    a.box(F.arm, 0.02, 0.98, 0.02, 0.2, 1.05, 0.2, 0.05, [0, 0, 0.18]).bar(F.arm, [-0.08, 1.48, -0.2], [-0.08, 1.48, 0.2], 0.15, 28).bar(F.dark, [-0.08, 1.48, 0.2], [-0.08, 1.48, 0.34], 0.085, 20);
    a.box(F.arm, 0.42, 1.52, 0, 0.95, 0.2, 0.2, 0.05, [0, 0, -0.08]).bar(F.dark, [0.86, 1.47, 0], [0.95, 1.46, 0], 0.09).bar(F.steel, [0.95, 1.46, 0], [1.02, 1.32, 0], 0.05).pipe(F.black, [[-0.1, 0.6, 0.14], [-0.22, 1.2, 0.14], [0.1, 1.68, 0.14], [0.7, 1.6, 0.12]], 0.025);
    a.bar(F.brass, [1.02, 1.32, 0], [1.08, 1.14, 0], 0.022, 12);
    return { still: k.pieces, movers: [{ pieces: a.pieces, at: [0, 0.2, z], how: "swing", by: 0.42, pace: 0.8 }], lamp: [-1.25, 1.45 + MAST, -1.2], tunnel: 0 };
  },
  packer: () => {                                                          // gantry that stacks cartons on pallets
    const k = new Kit(), r = new Kit();
    for (const sx of [-1, 1]) for (const sz of [-0.95, 0.42]) { k.box(F.sheet, sx * 1.1, 1.3, sz, 0.13, 2.6, 0.13, 0.015); k.slab(F.dark, sx * 1.1, 0.02, sz, 0.28, 0.04, 0.28); }
    for (const sz of [-0.95, 0.42]) k.box(F.sheet, 0, 2.62, sz, 2.36, 0.16, 0.14, 0.02); for (const sx of [-1, 1]) k.box(F.sheet, sx * 1.1, 2.62, -0.26, 0.14, 0.16, 1.4, 0.02);
    k.box(F.blue, 0, 2.62, 0.494, 1.5, 0.09, 0.012, 0.005).box(F.dark, 0.1, 2.74, -0.26, 0.34, 0.12, 1.5, 0.02).box(F.grey, 0.1, 2.92, 0, 0.42, 0.26, 0.42, 0.03);
    const pallet = (x: number, z: number, layers: number) => {
      for (const dz of [-0.3, 0, 0.3]) k.slab(F.wood, x, 0.05, z + dz, 0.82, 0.09, 0.09); for (let i = 0; i < 5; i++) k.slab(F.wood, x - 0.36 + i * 0.18, 0.105, z, 0.12, 0.022, 0.72);
      for (let l = 0; l < layers; l++) for (const dx of [-0.2, 0.2]) for (const dz of [-0.17, 0.17]) k.box(F.carton, x + dx, 0.23 + l * 0.225, z + dz, 0.38, 0.215, 0.33, 0.006);
    };
    pallet(-0.45, -0.72, 3); pallet(0.52, -0.72, 5);
    k.box(F.sheet, 1.5, 0.85, -0.85, 0.42, 1.65, 0.36, 0.02).slab(F.screen, 1.5, 1.25, -0.666, 0.22, 0.14, 0.008); mast(k, 1.1, 2.7, 0.42);
    r.bar(F.chrome, [-0.1, 0.05, 0], [-0.1, 0.95, 0], 0.035).bar(F.chrome, [0.1, 0.05, 0], [0.1, 0.95, 0], 0.035).box(F.dark, 0, 0.04, 0, 0.5, 0.1, 0.42, 0.02); for (const sx of [-1, 1]) for (const sz of [-1, 1]) r.bar(F.black, [sx * 0.16, -0.1, sz * 0.12], [sx * 0.16, 0, sz * 0.12], 0.045, 12);
    return { still: k.pieces, movers: [{ pieces: r.pieces, at: [0.1, 1.85, 0], how: "ram", by: -0.42, pace: 1.3 }], lamp: [1.1, 2.7 + MAST, 0.42], tunnel: 0 };
  },
};
const BOTTLE = new THREE.LatheGeometry([[0, 0], [0.06, 0], [0.062, 0.02], [0.062, 0.26], [0.045, 0.34], [0.022, 0.39], [0.022, 0.47], [0, 0.47]].map(([r, y]) => new THREE.Vector2(r, y)), 14), WHEEL = new THREE.TorusGeometry(0.12, 0.014, 8, 28);

const kinds = new Map<MachineKind, { still: THREE.BufferGeometry; movers: (Omit<Mover, "pieces"> & { geometry: THREE.BufferGeometry })[]; lamp: P3; tunnel: number }>();
/** The machine of a kind, built once and shared. Its middle is the line on which the products travel, its front looks to +z. */
export function machine(kind: MachineKind) {
  let m = kinds.get(kind);
  if (!m) { const b = BUILD[kind](); kinds.set(kind, (m = { still: mergePieces(b.still).geometry, movers: b.movers.map(({ pieces, ...x }) => ({ ...x, geometry: mergePieces(pieces).geometry })), lamp: b.lamp, tunnel: b.tunnel })); }
  return m;
}
/** Where a moving part is after `phase` (it runs with the speed of the station): height for a ram, angle for the others. */
export const moved = (m: Pick<Mover, "how" | "by" | "pace">, phase: number) => m.how === "turn" ? phase * m.pace : m.how === "swing" ? Math.sin(phase * m.pace) * m.by : (0.5 - 0.5 * Math.cos(phase * m.pace * 1.6)) ** 2 * m.by;

// ------------------------------------------------------------------ the hall
const H = 6.4;
/** Back wall, floor paint and lamps for a line that is `w` metres long; the wall stands at z = `back`. */
export function hall(w: number, back: number, front: number) {
  const k = new Kit(), len = w + 26, bays = Math.ceil(len / 5), x0 = -(bays * 5) / 2;
  k.slab(F.wall, 0, H / 2, back, bays * 5, H, 0.2).slab(F.plinth, 0, 0.5, back + 0.14, bays * 5, 1.0, 0.12).slab(F.iron, 0, 4.75, back + 0.11, bays * 5, 1.5, 0.06);
  for (let x = x0 + 0.3; x < -x0; x += 0.6) k.slab(F.rib, x, 2.5, back + 0.12, 0.1, 3.0, 0.05);
  for (let b = 0; b < bays; b++) {
    const x = x0 + b * 5; k.slab(F.iron, x, H / 2, back + 0.3, 0.3, H, 0.26).slab(F.lane, x, 0.75, back + 0.31, 0.32, 1.0, 0.28);
    for (let i = 0; i < 3; i++) k.slab(F.pane, x + 1.05 + i * 1.45, 4.75, back + 0.15, 1.32, 1.28, 0.04);
  }
  for (const [y, r, f] of [[3.98, 0.06, F.iron], [3.82, 0.045, F.red], [3.68, 0.04, F.blue]] as const) k.bar(f, [x0, y, back + 0.42], [-x0, y, back + 0.42], r, 10);
  for (const s of [-1, 1]) {                                                       // cabinets and an exit at both ends of the line
    const x = s * (w / 2 + 1.2); for (let i = 0; i < 3; i++) k.box(F.grey, x + s * i * 0.82, 1.05, back + 0.62, 0.8, 2.0, 0.6, 0.015).slab(F.black, x + s * i * 0.82, 1.5, back + 0.924, 0.3, 0.2, 0.01).slab(F.black, x + s * i * 0.82 + 0.3, 1.0, back + 0.924, 0.03, 0.2, 0.02);
    k.slab(F.exit, s * (w / 2 + 5), 2.55, back + 0.3, 0.6, 0.2, 0.05).slab(F.iron, s * (w / 2 + 5), 1.1, back + 0.24, 1.2, 2.2, 0.1).slab(F.steel, s * (w / 2 + 5), 1.07, back + 0.3, 1.0, 2.06, 0.05);
  }
  for (let x = x0 + 2.5; x < -x0; x += 5) k.slab(F.iron, x, H - 0.55, back + 3.2, 3.0, 0.08, 0.3).slab(F.lamp, x, H - 0.6, back + 3.2, 2.9, 0.02, 0.22);
  const flat = (f: Finish, x: number, z: number, a: number, d: number, y = 0.004) => k.slab(f, x, y, z, a, 0.004, d);
  flat(F.walk, 0, front + 0.95, w + 10, 1.7); for (const s of [0, 1.9]) flat(F.lane, 0, front + s, w + 10, 0.1, 0.006); flat(F.lane, 0, back + 1.5, w + 10, 0.1, 0.006);
  for (let x = -Math.floor((w + 20) / 8) * 4; x <= (w + 20) / 2; x += 4) flat(F.joint, x, 1, 0.025, 24, 0.002); for (const z of [-2, 2, 6, 10]) flat(F.joint, 0, z, w + 24, 0.025, 0.002);
  return mergePieces(k.pieces).geometry;
}
