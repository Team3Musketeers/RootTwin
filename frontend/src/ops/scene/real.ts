// Real models for three kinds of machine: the CAD press and the CNC of the 3D factory, and a KUKA arm. They replace what
// machines.ts builds, at the same place and size, on the tiers that can draw a hundred thousand triangles more.
import { useGLTF } from "@react-three/drei";
import { useLoader } from "@react-three/fiber";
import * as THREE from "three";
import { ColladaLoader } from "three/examples/jsm/loaders/ColladaLoader.js";
import { mergePieces, painted, trs, type Finish, type Piece } from "../../scene3d/merge";
import { glbKey } from "../../scene3d/models";
import { bake, LINKS, type RobotSpec } from "../../scene3d/robotMeshes";
import { armIK, KR16_2 } from "../../twin/kinematics";
import { asset } from "../../web";
import type { MachineKind } from "../pack";
import { Kit, machine, mast, MAST } from "./machines";

type Model = ReturnType<typeof machine>;
export const REAL: MachineKind[] = ["press", "mill", "robot"];

/** Fits what stands in `box` into the space w x h x d, on the floor, in the middle. */
function fit(box: THREE.Box3, w: number, h: number, d: number) {
  const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), k = Math.min(w / s.x, h / s.y, d / s.z);
  return new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
}
const taken = (o: THREE.Object3D, to: THREE.Matrix4, look: (m: THREE.MeshStandardMaterial) => Finish): Piece[] => {
  const out: Piece[] = [];
  o.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) out.push({ id: String(out.length), geometry: m.geometry, matrix: to.clone().multiply(m.matrixWorld), finish: look((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial) }); });
  return out;
};
/** The signal lamp on top of what is there at x, z. */
function lamp(still: Piece[], x: number, z: number): { still: THREE.BufferGeometry; lamp: [number, number, number] } {
  const bare = mergePieces(still).geometry, p = bare.attributes.position, k = new Kit(); let y = 0;
  for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < 0.09) y = Math.max(y, p.getY(i));
  mast(k, x, y - 0.01, z);
  const g = mergePieces([...still, ...k.pieces]).geometry; bare.dispose();
  return { still: g, lamp: [x, y - 0.01 + MAST, z] };
}
const done = new Map<string, Model>(), once = (kind: MachineKind, make: () => Model) => { let m = done.get(kind); if (!m) done.set(kind, (m = make())); return m; };

/** The press: its own finishes come with the file. Gears and bearings inside the closed gearbox are left out. */
const INSIDE = ["gIn", "gMid", "gOut", "brgIn", "brgIn2", "brgMid", "brgOut", "seal", "shaftIn", "shaftOut"].map((p) => glbKey(`PRS.${p}`)), MOVES = ["PRS.ram", "PRS.rod"].map(glbKey);
export function usePress(): Model {
  const { scene } = useGLTF(asset("models/press.glb"), false, true);
  return once("press", () => {
    scene.updateMatrixWorld(true);
    const parts = new Map<string, THREE.Object3D>(); scene.traverse((o) => { if (o.name.startsWith("PRS") && !parts.has(o.name)) parts.set(o.name, o); });
    const box = new THREE.Box3(); parts.forEach((o) => box.expandByObject(o));
    const to = fit(box, 2.7, 3.0, 1.9), k = to.getMaxScaleOnAxis(), look = (m: THREE.MeshStandardMaterial): Finish => { const u = m.userData as Partial<Finish>; return { color: m.color.clone(), rough: m.roughness, metal: m.metalness, relief: u.relief, glow: u.glow, grime: u.grime }; };
    const still: Piece[] = [], ram: Piece[] = [];
    parts.forEach((o, name) => { if (!INSIDE.includes(name)) (MOVES.includes(name) ? ram : still).push(...taken(o, to, look)); });
    return { ...machine("press"), ...lamp(still, -0.72, 0.3), movers: [{ geometry: mergePieces(ram).geometry, at: [0, 0, 0], how: "ram", by: -0.62 * k, pace: 1.1 }], tunnel: 0.75 };
  });
}
export function useMill(): Model {
  const { scene } = useGLTF(asset("models/sketchfab/cnc/cnc.glb"), false, true);
  return once("mill", () => {
    scene.updateMatrixWorld(true);
    const look = (m: THREE.MeshStandardMaterial): Finish => { const top = Math.max(m.color.r, m.color.g, m.color.b), clear = (m as THREE.MeshPhysicalMaterial).transmission > 0 || m.transparent; return clear ? { color: "#1b2836", rough: 0.08, metal: 0.3 } : { color: m.map ? "#4b525b" : m.color.clone().multiplyScalar(Math.min(1, 0.6 / Math.max(top, 0.01))), rough: Math.max(0.2, m.roughness), metal: Math.min(0.6, m.metalness), relief: 0.15, grime: true }; };
    return { ...machine("mill"), ...lamp(taken(scene, fit(new THREE.Box3().setFromObject(scene), 3.1, 2.6, 2.6), look), 0.5, 0), tunnel: 1.3 };
  });
}

const KUKA: RobotSpec = { prefix: "", dir: "kr16_2", scale: 1.12, a4dz: -0.035, flange: 0.158, paint: "#d9620f" }, OWN: Finish = { color: "#ffffff", rough: 0.42, metal: 0.1, relief: 0.2 };
const useLinks = () => useLoader(ColladaLoader, LINKS.map((l) => asset(`models/robots/${KUKA.dir}/${l}.dae`))) as unknown as { scene: THREE.Object3D }[];
/** The arm bent so that its torch points down at the belt; it turns around its foot as one piece. */
export function useRobot(): Model {
  const links = useLinks();
  return once("robot", () => {
    const s = KUKA.scale, d = KR16_2, own = machine("robot"), foot = own.movers[0].at, j = armIK([-foot[2], 1.02 - foot[1], 0], d, s), rad = (n: string) => (j[n] * Math.PI) / 180;
    const at: [number, number, number][] = [[0, 0.3, 0], [d.shoulderX, d.shoulderY, 0], [0, d.l1, 0], [d.l2, 0, 0], [0, 0, 0], [d.wrist, 0, 0]], turn: [number, number, number][] = [[0, 0, 0], [0, 0, -rad("J2")], [0, 0, -rad("J3")], [0, 0, 0], [0, 0, -rad("J5")], [0, 0, 0]];
    const pieces: Piece[] = [], frame = new THREE.Matrix4().makeRotationY(-Math.PI / 2), put = (geometry: THREE.BufferGeometry, m: THREE.Matrix4, finish = OWN) => pieces.push({ id: String(pieces.length), geometry, matrix: m.clone(), finish });
    links.forEach((l, i) => { if (i) frame.multiply(trs(at[i - 1].map((v) => v * s), turn[i - 1])); put(painted(bake(l.scene, i, KUKA), OWN), frame); });
    const bar = (x: number, r: number, h: number, f: Finish) => put(new THREE.CylinderGeometry(r * s, r * s, h * s, 16), frame.clone().multiply(trs([x * s, 0, 0], [0, 0, Math.PI / 2])), f);
    bar(0.06, 0.045, 0.12, { color: "#1d2127", rough: 0.5, metal: 0 }); bar(0.19, 0.02, 0.16, { color: "#1d2127", rough: 0.5, metal: 0 }); bar(0.285, 0.014, 0.05, { color: "#c46a3a", rough: 0.3, metal: 1 });
    return { ...own, movers: [{ geometry: mergePieces(pieces).geometry, at: foot, how: "swing", by: 0.42, pace: 0.8 }] };
  });
}
