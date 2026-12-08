// Dev-only: export the static hall as scene.glb for the ambient-occlusion bake (scripts/bake_ao.py). Loaded on demand
// from the console (window.__exportStatic), so GLTFExporter never ships in the production bundle.
// The file holds two meshes in world space, which is all an AO bake needs:
//   floor     - the hall floor plane with its own UVs (the baked image is mapped back through them)
//   occluders - every other visible static mesh (instances expanded), positions only, one merged mesh
// Skipped: groups named "dynamic" (workers, AGVs, workpieces, bench, probes), skinned meshes, lines / points,
// see-through or overlay materials (glass, contact shadow, footprint decals) and flat floor markings.
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

const shown = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible || p.name === "dynamic") return false; return true; };
const solid = (m: THREE.Material) => m.visible && !(m.transparent && (m.opacity < 0.5 || !m.depthWrite)) && m.depthTest !== false;

export async function exportStatic(scene: THREE.Scene, { download = true } = {}) {
  scene.updateMatrixWorld(true);
  const pos: number[] = [], idx: number[] = [];
  let floor: THREE.Mesh | null = null, meshes = 0, skipped = 0;
  const v = new THREE.Vector3(), world = new THREE.Matrix4(), inst = new THREE.Matrix4();
  const add = (g: THREE.BufferGeometry, mw: THREE.Matrix4) => {
    const p = g.attributes.position, base = pos.length / 3;
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mw);
      pos.push(v.x, v.y, v.z); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    if (y1 < 0.05 && y1 - y0 < 0.03) { pos.length = base * 3; skipped++; return; }   // floor markings: would only darken their own edges
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(base + i);
    meshes++;
  };
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !shown(m)) return;
    if (m.name === "floor") { floor = m; return; }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if ((m as THREE.SkinnedMesh).isSkinnedMesh || /Line|Points|Sprite/.test(m.type) || !mats.some(solid) || !m.geometry.attributes.position) { skipped++; return; }
    const im = m as THREE.InstancedMesh;
    if (im.isInstancedMesh) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, inst); add(m.geometry, world.multiplyMatrices(m.matrixWorld, inst)); }
    else add(m.geometry, m.matrixWorld);
  });
  if (!floor) throw new Error("no mesh named 'floor': open the factory overview (Esc) and try again");
  const f = floor as THREE.Mesh;
  const out = new THREE.Scene();
  const fg = f.geometry.clone().applyMatrix4(f.matrixWorld);
  const fm = new THREE.Mesh(fg, new THREE.MeshStandardMaterial()); fm.name = "floor";
  const og = new THREE.BufferGeometry();
  og.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  og.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  const om = new THREE.Mesh(og, new THREE.MeshStandardMaterial()); om.name = "occluders";
  out.add(fm, om);
  const glb = (await new GLTFExporter().parseAsync(out, { binary: true })) as ArrayBuffer;
  og.dispose(); fg.dispose();
  const blob = new Blob([glb], { type: "model/gltf-binary" });
  console.info(`scene.glb: ${meshes} meshes, ${idx.length / 3} occluder triangles, ${skipped} skipped, ${(blob.size / 1e6).toFixed(1)} MB`);
  if (download) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "scene.glb"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  return blob;
}
