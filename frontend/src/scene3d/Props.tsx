// Shop-floor dressing with real CC0 photo-scanned assets (Poly Haven): tool chests and carts at the stations,
// barrels and a welding cart, cartons at the outfeed, fire extinguishers on the columns, a metal rack, wall piping.
import { Suspense, useEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { ST } from "../twin/layout";
import { useAssetAvailable } from "./assetLoader";
import { useView } from "./context";
import { mergeTextured, staticInstances, trs } from "./merge";
import { asset } from "../web";

type P = { id: string; pos: [number, number, number]; rot?: number; height: number };
const ph = (id: string) => asset(`models/polyhaven/${id}/${id}.gltf`);
export const PROPS: P[] = [
  { id: "metal_tool_chest", pos: [ST.cnc + 2.4, 0, -2.9], rot: Math.PI, height: 1.05 },
  { id: "tool_cart", pos: [ST.press - 2.3, 0, 2.8], rot: 0.3, height: 0.95 },
  { id: "portable_welding_cart", pos: [9.4, 0, -3.2], rot: Math.PI / 2, height: 1.1 },
  { id: "industrial_storage_cart", pos: [9.4, 0, 3.0], rot: -Math.PI / 2, height: 0.9 },
  { id: "hand_truck", pos: [ST.dispenser + 2.2, 0, 2.6], rot: -0.6, height: 1.2 },
  { id: "cardboard_box_01", pos: [29.6, 0, 3.4], height: 0.45 },
  { id: "cardboard_box_01", pos: [30.2, 0, 3.6], rot: 0.4, height: 0.45 },
  { id: "cardboard_box_01", pos: [29.9, 0.45, 3.5], rot: 1.2, height: 0.45 },
  { id: "Barrel_01", pos: [ST.press + 2.6, 0, -2.6], height: 0.9 },
  { id: "Barrel_01", pos: [ST.press + 3.3, 0, -2.4], rot: 1, height: 0.9 },
  { id: "plastic_crate_03", pos: [ST.vision + 1.6, 0, 2.9], height: 0.32 },
  { id: "power_box_01", pos: [-3.2, 0, -13.2], height: 1.2 },
  { id: "worn_metal_rack", pos: [ST.cnc - 2.5, 0, -6.4], height: 2.0 },
  ...[-36, -16, 4, 24].map((x): P => ({ id: "korean_fire_extinguisher_01", pos: [x + 0.45, 0, -15.5], height: 0.6 })),
  { id: "modular_industrial_pipes_01", pos: [-10, 6.5, -15.6], height: 1.6 },
];

const KINDS = [...new Set(PROPS.map((p) => p.id))].map((id) => ({ id, at: PROPS.filter((p) => p.id === id) }));

/** Every prop of one kind: its meshes merged per material, one instance per place it stands, base on the floor. */
function Kind({ id, at }: { id: string; at: P[] }) {
  const { scene } = useGLTF(ph(id), false, true);            // no Draco (CDN), Meshopt decoder bundled
  const meshes = useMemo(() => {
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const ground = new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z);
    const spots = at.map((p) => { const k = p.height / Math.max(size.y, 1e-6); return trs(p.pos, [0, p.rot ?? 0, 0], [k, k, k]).multiply(ground); });
    const parts = new Map<THREE.Material, { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[]>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) parts.set(m.material as THREE.Material, [...(parts.get(m.material as THREE.Material) ?? []), { geometry: m.geometry, matrix: m.matrixWorld }]);
    });
    return [...parts].map(([material, items]) => staticInstances(mergeTextured(items), material, spots));
  }, [scene, at]);
  useEffect(() => () => meshes.forEach((m) => { m.geometry.dispose(); m.dispose(); }), [meshes]);
  return <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</>;
}
function Available(k: { id: string; at: P[] }) {
  return useAssetAvailable(ph(k.id)) ? <Suspense fallback={null}><Kind {...k} /></Suspense> : null;
}

export function Props() {
  const v = useView();
  return <group visible={v.mode === "factory"} matrixAutoUpdate={false}>{KINDS.map((k) => <Available key={k.id} {...k} />)}</group>;
}
