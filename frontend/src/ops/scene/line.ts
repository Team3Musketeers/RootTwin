// A plant pack as a place: every station becomes a base frame with its drive built from the component models, one after
// the other along the shaft, and behind it the outline of the machine it moves. No drawing is needed for a new company.
import * as THREE from "three";
import { geometryFor } from "../../scene3d/cad";
import { mergePieces, trs, type Finish, type Piece } from "../../scene3d/merge";
import { finishOf } from "../../scene3d/paint";
import type { MachineKind, Plant, Station } from "../pack";
import { AXIS, BESIDE, modelOf, type Model } from "./models";

export const PITCH = 4.4, K = 1.45;                                         // distance between stations; the drives are drawn 1.45 times bigger than the machines, to be readable
export const DECK = 0.2 * K, SHAFT = DECK + AXIS * K;                       // height of the base frame, height of the shafts
const BACK = -1.9, BELT_Y = 0.95;                                          // where the products travel
export interface Place { comp: number; model: Model; x: number; y: number; z: number }
export interface Bay { station: Station; x: number; width: number; places: Place[]; units: number[] }      // units: z of each machine of a group

/** Where everything stands (m). Components are scaled by K around their own origin. */
export function layout(plant: Plant): Bay[] {
  const n = plant.stations.length;
  return plant.stations.map((station, i) => {
    const comps = station.comps.map((c) => ({ comp: c, model: modelOf(plant.comps[c].spec), beside: BESIDE.includes(plant.comps[c].type) }));
    const train = comps.filter((c) => !c.beside), side = train.length ? comps.filter((c) => c.beside) : [], main = train.length ? train : comps, gap = train.length ? 0 : 0.18;
    const length = (l: typeof comps, g: number) => l.reduce((a, c) => a + c.model.len + g, -g), x = (i - (n - 1) / 2) * PITCH, places: Place[] = [];
    let at = -length(main, gap) / 2, y = 0, z = 0;
    const put = (c: (typeof comps)[number], dx: number, dy: number, dz: number) => places.push({ comp: c.comp, model: c.model, x: x + dx * K, y: SHAFT + dy * K, z: dz * K });
    for (const c of main) { put(c, at, y, z); at += c.model.len + gap; y += c.model.out[0]; z += c.model.out[1]; }
    at = -length(side, 0.22) / 2;
    for (const c of side) { put(c, at, 0, 0.62); at += c.model.len + 0.22; }
    return { station, x, width: (Math.max(length(main, gap), length(side, 0.22)) + 0.34) * K, places, units: Array.from({ length: station.units }, (_, k) => -k * 1.25 * K) };
  });
}

// ------------------------------------------------------------------ steel around the drives
const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => trs([x, y, z], [rx, ry, rz]);
const box = (w: number, h: number, d: number, r = 0.01) => geometryFor({ kind: "rbox", size: [w, h, d], r }), cyl = (r: number, h: number, r2?: number) => geometryFor({ kind: "cyl", r, h, r2 });
const DECKS: Finish = { color: "#3a4049", rough: 0.55, metal: 0.4 }, PLATE: Finish = { color: "#4a515b", rough: 0.5, metal: 0.5 }, LEG: Finish = { color: "#2a2f36", rough: 0.6, metal: 0.4 };
export function frames(bays: Bay[]) {
  const p: Piece[] = [], add = (geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, finish: Finish) => p.push({ id: String(p.length), geometry, matrix, finish });
  for (const b of bays) for (const z of b.units) {
    const side = b.places.some((q) => q.z > 0.5 * K), front = (side ? 0.86 : 0.5) * K, back = -0.36 * K, depth = front - back, mid = z + (front + back) / 2;
    add(box(b.width, 0.02, depth, 0.004), M(b.x, DECK - 0.01, mid), PLATE);
    for (const dz of [-depth / 2 + 0.05, depth / 2 - 0.05]) add(box(b.width, 0.12, 0.06, 0.006), M(b.x, DECK - 0.08, mid + dz), DECKS);
    for (const dx of [-b.width / 2 + 0.05, 0, b.width / 2 - 0.05]) { add(box(0.06, 0.12, depth - 0.1, 0.006), M(b.x + dx, DECK - 0.08, mid), DECKS); for (const dz of [-depth / 2 + 0.05, depth / 2 - 0.05]) add(cyl(0.035, 0.06), M(b.x + dx, 0.03, mid + dz), LEG); }
  }
  return mergePieces(p).geometry;
}
/** The conveyor that links the stations. */
export function conveyor(bays: Bay[]) {
  const p: Piece[] = [], add = (geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, finish: Finish) => p.push({ id: String(p.length), geometry, matrix, finish });
  const x0 = bays[0].x - PITCH * 0.75, x1 = bays[bays.length - 1].x + PITCH * 0.75, len = x1 - x0, cx = (x0 + x1) / 2;
  for (const dz of [-0.24, 0.24]) add(box(len, 0.09, 0.03, 0.006), M(cx, BELT_Y - 0.03, BACK + dz), DECKS);
  add(box(len, 0.02, 0.44, 0.004), M(cx, BELT_Y - 0.02, BACK), { color: "#1c1f24", rough: 0.85, metal: 0 });
  for (let x = x0 + 0.3; x < x1; x += 1.5) for (const dz of [-0.24, 0.24]) add(box(0.05, BELT_Y - 0.06, 0.05, 0.006), M(x, (BELT_Y - 0.06) / 2, BACK + dz), DECKS);
  return mergePieces(p).geometry;
}
export const track = (bays: Bay[]) => ({ x0: bays[0].x - PITCH * 0.72, x1: bays[bays.length - 1].x + PITCH * 0.72, y: BELT_Y + 0.11, z: BACK });

/** Outline of the machine that a drive moves, drawn like a blueprint: faint volume, clear edges. */
export function outline(kind: MachineKind) {
  const g: [THREE.BufferGeometry, THREE.Matrix4][] = [], add = (geo: THREE.BufferGeometry, m: THREE.Matrix4) => g.push([geo, m]), sharp = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d), tube = (r: number, h: number, r2 = r, seg = 20) => new THREE.CylinderGeometry(r2, r, h, seg);
  const z = BACK;
  if (kind === "press") { for (const s of [-1, 1]) add(sharp(0.28, 2.5, 0.9), M(s * 0.85, 1.25, z)); add(sharp(2, 0.5, 1), M(0, 2.6, z)); add(sharp(1.3, 0.34, 0.7), M(0, 1.75, z)); add(tube(0.18, 0.5), M(0, 2.15, z)); }
  if (kind === "mill") { add(sharp(2.3, 2.1, 1.2), M(0, 1.05, z)); add(sharp(0.9, 0.9, 0.04), M(-0.25, 1.35, z + 0.61)); add(sharp(0.36, 0.6, 0.06), M(0.9, 1.4, z + 0.62)); }
  if (kind === "carousel") { add(tube(0.95, 0.3, 0.95, 32), M(0, 0.75, z)); add(tube(0.95, 0.12, 0.95, 32), M(0, 1.9, z)); add(tube(0.18, 1.3), M(0, 1.3, z)); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; add(tube(0.035, 0.36, 0.035, 8), M(Math.cos(a) * 0.82, 1.1, z + Math.sin(a) * 0.82)); } }
  if (kind === "conveyor") { add(sharp(2.4, 0.16, 0.7), M(0, 1.02, z)); for (const s of [-1, 1]) add(tube(0.14, 0.7), M(s * 1.15, 1.02, z, Math.PI / 2)); add(sharp(0.5, 0.6, 0.6), M(0.3, 1.5, z)); }
  if (kind === "tank") { for (const s of [-0.6, 0.6]) { add(tube(0.5, 1.7, 0.5, 28), M(s, 1.25, z)); add(tube(0.5, 0.22, 0.2, 28), M(s, 2.2, z)); } add(tube(0.07, 1.2), M(0, 0.5, z, 0, 0, Math.PI / 2)); }
  if (kind === "pumpset") { add(tube(0.2, 3.6, 0.2, 20), M(0, 1.7, z, 0, 0, Math.PI / 2)); for (const s of [-0.9, 0, 0.9]) add(tube(0.13, 1.2), M(s, 1.05, z)); add(sharp(0.5, 0.5, 0.4), M(0, 1.7, z)); }
  if (kind === "robot") { add(tube(0.34, 0.5, 0.28, 20), M(-0.3, 0.25, z)); add(sharp(0.26, 1.1, 0.26), M(-0.18, 1.0, z, 0, 0, -0.25)); add(sharp(1.1, 0.22, 0.22), M(0.42, 1.62, z, 0, 0, -0.2)); add(tube(0.05, 0.4, 0.02, 10), M(0.98, 1.3, z)); add(sharp(2.4, 0.04, 1.3), M(0, 2.2, z)); }
  if (kind === "packer") { for (const s of [-1, 1]) for (const d of [-1, 1]) add(sharp(0.1, 2.3, 0.1), M(s * 1.05, 1.15, z + d * 0.5)); add(sharp(2.2, 0.14, 1.1), M(0, 2.3, z)); add(sharp(0.7, 0.4, 0.6), M(0.1, 1.75, z)); add(sharp(0.9, 0.7, 0.8), M(0, 1.3, z)); }
  const solid = new THREE.BufferGeometry(), edges: number[] = [], pos: number[] = [], v = new THREE.Vector3();
  for (const [geo, m] of g) {
    const f = geo.toNonIndexed().attributes.position, e = new THREE.EdgesGeometry(geo, 28).attributes.position;
    for (let i = 0; i < f.count; i++) { v.fromBufferAttribute(f, i).applyMatrix4(m); pos.push(v.x, v.y, v.z); }
    for (let i = 0; i < e.count; i++) { v.fromBufferAttribute(e, i).applyMatrix4(m); edges.push(v.x, v.y, v.z); }
  }
  solid.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return { solid, edges: new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(edges, 3)) };
}

// ------------------------------------------------------------------ a component as few meshes as possible
export interface Body { mesh: THREE.Mesh; spin: number; slide: number; home: THREE.Vector3 }
const merged = new WeakMap<Model, { geometry: THREE.BufferGeometry; spin: number; slide: number; home: THREE.Vector3 }[]>();
/** The outside of a component for the overview: one mesh per movement. */
export function lite(model: Model, material: THREE.Material): { root: THREE.Group; bodies: Body[] } {
  let sets = merged.get(model);
  if (!sets) {
    const by = new Map<string, Piece[]>(), info = new Map<string, { spin: number; slide: number; home: THREE.Vector3 }>();
    for (const p of model.pieces) {
      if (p.inside) continue;
      const moves = !!(p.spin || p.slide), key = moves ? `${p.spin ?? 0}|${p.slide ?? 0}|${p.pos ?? ""}` : "still", f = finishOf(p.mat) ?? { color: "#9aa3ad", rough: 0.5, metal: 0.5 };
      if (!by.has(key)) { by.set(key, []); info.set(key, { spin: p.spin ?? 0, slide: p.slide ?? 0, home: moves ? new THREE.Vector3(...(p.pos ?? [0, 0, 0])) : new THREE.Vector3() }); }
      by.get(key)!.push({ id: p.id, geometry: p.g, matrix: moves ? new THREE.Matrix4() : trs(p.pos), finish: { ...f, relief: 0, grime: false } });
    }
    merged.set(model, (sets = [...by].map(([k, pieces]) => ({ geometry: mergePieces(pieces).geometry, ...info.get(k)! }))));
  }
  const root = new THREE.Group(), bodies = sets.map((s) => { const mesh = new THREE.Mesh(s.geometry, material); mesh.position.copy(s.home); mesh.castShadow = mesh.receiveShadow = true; root.add(mesh); return { mesh, spin: s.spin, slide: s.slide, home: s.home }; });
  return { root, bodies };
}
