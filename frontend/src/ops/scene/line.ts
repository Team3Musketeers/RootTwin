// A plant pack as a place: every station becomes a base frame with its drive built from the component models, one after
// the other along the shaft, and behind it the machine it moves (machines.ts). No drawing is needed for a new company.
import * as THREE from "three";
import { geometryFor } from "../../scene3d/cad";
import { mergePieces, trs, type Finish, type Piece } from "../../scene3d/merge";
import { finishOf } from "../../scene3d/paint";
import type { Plant, Station } from "../pack";
import { AXIS, BESIDE, modelOf, type Model } from "./models";

export const PITCH = 4.4, K = 1.45;                                         // distance between stations; the drives are drawn 1.45 times bigger than the machines, to be readable
export const DECK = 0.2 * K, SHAFT = DECK + AXIS * K;                       // height of the base frame, height of the shafts
export const BACK = -1.9;
const BELT_Y = 0.95;                                          // where the products travel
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

/** Water travels in a pipe, not in boxes on a belt. Where a machine fills, packs or forms pieces there is a belt. */
export const piped = (plant: Plant) => plant.stations.some((s) => s.machine === "pumpset") && !plant.stations.some((s) => ["carousel", "packer", "press", "mill", "robot"].includes(s.machine));
export function pipeline(bays: Bay[]) {
  const p: Piece[] = [], add = (geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, finish: Finish) => p.push({ id: String(p.length), geometry, matrix, finish }), { x0, x1 } = track(bays), PIPE: Finish = { color: "#2b5c95", rough: 0.4, metal: 0.14, relief: 0.3 }, RING: Finish = { color: "#a4abb4", rough: 0.32, metal: 0.92 };
  add(cyl(0.2, x1 - x0), M((x0 + x1) / 2, BELT_Y, BACK, 0, 0, Math.PI / 2), PIPE);
  for (const b of bays) for (const s of [-1, 1]) { const x = b.x + s * (PITCH / 2 - 0.35); for (const d of [-0.025, 0.025]) add(cyl(0.29, 0.035), M(x + d, BELT_Y, BACK, 0, 0, Math.PI / 2), RING); add(box(0.09, BELT_Y - 0.2, 0.09, 0.006), M(x - s * 0.4, (BELT_Y - 0.2) / 2, BACK), DECKS); add(box(0.34, 0.04, 0.3, 0.006), M(x - s * 0.4, 0.02, BACK), DECKS); add(box(0.2, 0.05, 0.42, 0.01), M(x - s * 0.4, BELT_Y - 0.2, BACK), DECKS); }
  return mergePieces(p).geometry;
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
