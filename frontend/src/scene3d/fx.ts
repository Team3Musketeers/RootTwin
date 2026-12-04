// Per-part visual overrides shared by the 3D renderers and the game UI, read every frame (no React state):
// world-space poses (repair-bench flights), glows (quiz feedback, next part to fit), forced visibility of parts hidden
// inside a real model, "new part" (no fault colour), landing flashes.
import * as THREE from "three";

export const now = () => performance.now() / 1000;

export const fx = {
  pose: new Map<string, { pos: THREE.Vector3; scale: number }>(),
  rest: new Map<string, THREE.Vector3>(),               // each part's local rest position (written by its renderer)
  glow: new Map<string, { color: THREE.Color; until: number; blink: boolean }>(),
  show: new Set<string>(),
  inside: new Set<string>(),                            // parts hidden inside a real casting (not clickable targets)
  fresh: new Set<string>(),
  flashes: [] as { pos: THREE.Vector3; t0: number; color: string }[],
};

const colors = new Map<string, THREE.Color>();
export function glow(partId: string, color: string, seconds: number, blink = false) {
  if (!colors.has(color)) colors.set(color, new THREE.Color(color));
  fx.glow.set(partId, { color: colors.get(color)!, until: now() + seconds, blink });
}
/** World box of a part (or machine) from its own meshes, without the helpers (selection ring, leader line). */
const tmpBox = new THREE.Box3();
export function partBox(root: THREE.Object3D, out = new THREE.Box3()) {
  out.makeEmpty();
  root.updateWorldMatrix(true, true);
  const visit = (o: THREE.Object3D) => {
    if (o.userData.helper) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      out.union(tmpBox.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  return out;
}

export function flash(pos: THREE.Vector3, color = "#22c55e") {
  fx.flashes.push({ pos: pos.clone(), t0: now(), color });
  if (fx.flashes.length > 8) fx.flashes.shift();
}
